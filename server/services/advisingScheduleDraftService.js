// Compatibility contract for main's course-draft API. All new edits use the same draft as settlement,
// slot assignment and student schedule views; the legacy collection is read only for lazy migration.
const mongoose = require('mongoose');
const Draft = require('../models/AdvisingDraft');
const Legacy = require('../models/AdvisingScheduleDraft');
const Offering = require('../models/CourseOffering');
const User = require('../models/User');
const Term = require('../models/AcademicTerm');
const core = require('./advisingDraftService');
const AppError = require('../utils/AppError');
const { SLOT_TYPES } = require('../utils/offeringRules');
const { API_STATUS, slotDto } = require('../utils/advisingScheduleRules');
const idOf = (value) => String(value?._id || value);
const staffOnly = (staff) => { if (!['advisor','coordinator'].includes(staff?.role)) throw new AppError(403, 'Only Advisors and Coordinators may manage drafts.'); };
async function resolveId(id, staff) {
  staffOnly(staff);
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(404,'Schedule draft not found.');
  if (await Draft.exists({ _id:id })) return id;
  const legacy = await Legacy.findById(id);
  if (!legacy) throw new AppError(404,'Schedule draft not found.');
  const existing = await Draft.findOne({student:legacy.student,academicTerm:legacy.academicTerm});
  const offerings = await Offering.find({_id:{$in:legacy.entries.map(e=>e.offering)}});
  if (offerings.length!==legacy.entries.length) throw new AppError(409,'A legacy offering is missing. Repair the original draft before importing it.');
  const legacyOfferingIds = new Set(legacy.entries.map((entry)=>idOf(entry.offering)));
  if(existing && [...legacyOfferingIds].some(offeringId=>!existing.courses.some(course=>idOf(course.offering)===offeringId))) {
    throw new AppError(409,'Two existing draft versions contain different course selections. Neither has been overwritten; reconcile them before importing.');
  }
  let canonical = existing;
  if (!canonical) {
    try {
      canonical = await Draft.findOneAndUpdate(
        {student:legacy.student,academicTerm:legacy.academicTerm},
        {$setOnInsert:{_id:legacy._id,student:legacy.student,academicTerm:legacy.academicTerm,
          courses:offerings.map(o=>({course:o.course,offering:o._id,slots:[]})),
          history:[{actor:staff._id,event:'Imported existing course draft',note:'Original legacy record retained.'}]}},
        {upsert:true,new:true,runValidators:true,setDefaultsOnInsert:true},
      );
    } catch (error) {
      // The unique student/term index makes concurrent migrations converge on one canonical draft.
      if (error.code !== 11000) throw error;
      canonical = await Draft.findOne({student:legacy.student,academicTerm:legacy.academicTerm});
      if (!canonical || [...legacyOfferingIds].some(offeringId=>!canonical.courses.some(course=>idOf(course.offering)===offeringId))) throw error;
    }
  }
  // Keep the operation retryable: if this write fails, the canonical draft already exists and a retry repairs status.
  await User.updateOne({_id:legacy.student},{$set:{scheduleStatus:'Draft',blockingStep:'Advisor review'}});
  return canonical.id;
}
const offeringDto = (course) => ({id:course.offering.id,course:{id:course.id,code:course.code,name:course.name,creditHours:course.creditHours,type:course.type,prerequisites:course.prerequisites||[]},
  remainingSlots:course.offering.slots.reduce((sum,s)=>sum+Math.max(0,s.remainingCapacity),0),
  // Req 75-78: the slot types the course needs a group of.
  slotTypes:SLOT_TYPES.filter((type)=>course.offering.slots.some((s)=>s.type===type))});
// Req 75-78: the lecture, tutorial and lab group chosen for a course (null when not chosen yet).
const chosenSlotsDto = (course) => Object.fromEntries(SLOT_TYPES.map((type) => [type,
  slotDto((course.offering?.slots || []).find((s) => s.type === type && course.selectedSlots.some((chosen) => idOf(chosen) === idOf(s)))) || null]));
async function describe(view) {
  const term = await Term.findById(view.academicTerm);
  const student = await User.findById(view.student.id).select('email major currentSemester gpa');
  const stored = await Draft.findById(view.id).select('updatedAt version history');
  // Req 80 & 81: where the schedule is in its workflow, and when it was last processed.
  const processed = [...stored.history].reverse().find((entry) => entry.event === 'Processed');
  return {id:view.id,status:API_STATUS[view.status]??view.status,statusLabel:view.status,version:stored.version??0,processedAt:processed?.at??null,
    student:{...view.student,email:student.email,major:student.major,currentSemester:student.currentSemester,gpa:student.gpa??null},
    term:{id:term.id,label:view.term,season:term.season,academicYear:term.academicYear},
    creditHours:{selected:view.selectedHours,allowed:view.allowance,extra:view.extraHours,remaining:view.remainingHours},
    entries:view.courses.map(c=>({offering:offeringDto(c),mandatory:c.mandatory,extraRequest:c.extraRequest,slots:chosenSlotsDto(c)})),
    bachelorProject:view.bachelorProject, bachelorProjectEligibility:view.bachelorProjectEligibility,
    // Req 79: every problem that keeps the schedule from being marked ready or processed (Req 80 & 81 check the same).
    issues:view.issues??[],
    // Preserve Req83's existing request candidates, including eligible retakes. The
    // ordinary Add course list deliberately excludes mandatory courses (Req63).
    extraHoursCourses:view.eligibleCourses.filter(c=>!view.courses.some(selected=>selected.id===c.id))
      .map(c=>({id:c.id,code:c.code,name:c.name,creditHours:c.creditHours})),
    preferences:view.preferences,history:view.history??[],updatedAt:stored.updatedAt};
}
async function getContext(){
  const [students,terms]=await Promise.all([User.find({role:'advising_student',isActive:true}).sort({fullName:1}),Term.find().sort({termStart:-1})]);
  return {students:students.map(s=>({id:s.id,fullName:s.fullName,email:s.email,studentId:s.studentId,major:s.major,currentSemester:s.currentSemester})),
    terms:terms.map(t=>({id:t.id,label:`${t.season} ${t.academicYear}`,season:t.season,academicYear:t.academicYear}))};
}
async function createDraft({studentId,academicTermId},staff){
  staffOnly(staff);
  if(!mongoose.isObjectIdOrHexString(studentId)||!mongoose.isObjectIdOrHexString(academicTermId))throw new AppError(400,'Choose a valid student and academic term.');
  const legacy=await Legacy.findOne({student:studentId,academicTerm:academicTermId});
  if(legacy)return getDraft(legacy.id,staff);
  const existing=await Draft.findOne({student:studentId,academicTerm:academicTermId});
  if(existing)return getDraft(existing.id,staff);
  return describe(await core.create(staff,{student:studentId,academicTerm:academicTermId}));
}
async function getDraft(id,staff){return describe(await core.get(staff,await resolveId(id,staff)));}
async function getEligibleCourses(id,staff){
  const view=await core.get(staff,await resolveId(id,staff));
  if(view.status!=='Draft')return [];
  return view.eligibleCourses.filter(c=>!c.mandatory&&!view.courses.some(e=>e.id===c.id)).map(offeringDto);
}
// Req 63: surface mandatory retakes with an offering in this term so staff can select them first.
async function getMandatoryCourses(id,staff){
  const view=await core.get(staff,await resolveId(id,staff));
  if(view.status!=='Draft')return [];
  const selected=new Set(view.courses.map((course)=>course.id));
  return view.mandatoryCourses.filter((course)=>course.offering&&!selected.has(course.id)).map(offeringDto);
}
async function selectedOffering(id,offeringId,staff){
  const canonicalId=await resolveId(id,staff);
  if(!mongoose.isObjectIdOrHexString(offeringId))throw new AppError(400,'Choose a valid course offering.');
  const offering=await Offering.findById(offeringId);
  if(!offering)throw new AppError(404,'Course offering not found.');
  return {canonicalId,offering};
}
async function addNonMandatoryCourse(id,offeringId,staff){
  const {canonicalId,offering}=await selectedOffering(id,offeringId,staff);
  if(!(await getEligibleCourses(canonicalId,staff)).some(o=>o.id===offering.id))throw new AppError(409,'This course is not currently eligible for this draft.');
  return describe(await core.mutate(staff,canonicalId,'add-course',{course:idOf(offering.course)}));
}
async function addMandatoryCourse(id,offeringId,staff){
  const {canonicalId,offering}=await selectedOffering(id,offeringId,staff);
  const candidates=await getMandatoryCourses(canonicalId,staff);
  if(!candidates.some((course)=>course.id===offering.id&&course.course.id===idOf(offering.course)))throw new AppError(409,'This mandatory course has no published offering in the selected term.');
  return describe(await core.mutate(staff,canonicalId,'add-course',{course:idOf(offering.course)}));
}
async function removeNonMandatoryCourse(id,offeringId,staff){
  const {canonicalId,offering}=await selectedOffering(id,offeringId,staff);
  return describe(await core.mutate(staff,canonicalId,'remove-course',{course:idOf(offering.course)}));
}
async function saveDraft(id,staff){return describe(await core.mutate(staff,await resolveId(id,staff),'save'));}
async function setBachelorProject(id, body, staff){return describe(await core.setBachelorProject(staff,await resolveId(id,staff),body));}
module.exports={getContext,createDraft,getDraft,getEligibleCourses,getMandatoryCourses,addMandatoryCourse,addNonMandatoryCourse,removeNonMandatoryCourse,saveDraft,setBachelorProject,resolveCanonicalId:resolveId};
