// The slot-change request tests (Req 40-42) start from the advising scene (advisingScheduleScene) with the student's
// schedule complete and Ready for Student Review, reached through the real Coordinator routes (Req 76, 80):
// CSEN 401 lecture group 2 (Sunday) and tutorial group 1 (Monday), CSEN 403 lecture group 1 (Saturday) and lab
// group 1 (Tuesday).
const CourseOffering = require('../../models/CourseOffering');
const { as, makeScene, seatsTaken } = require('./advisingScheduleScene');

const draftPath = (draft) => `/api/advising-schedule-drafts/${draft.id}`;

async function makeReadyScene() {
  const scene = await makeScene();
  const { coordinator, draft, programming, languages, slotOf } = scene;
  const lecture2 = slotOf(programming, 'lecture', 2);
  // The scene starts lecture group 2 full; free its seat so it can be chosen.
  await CourseOffering.updateOne({ _id: programming._id, 'slots._id': lecture2._id }, { $set: { 'slots.$.assignedStudentCount': 0 } });

  const assigned = {
    csen401: { lecture: lecture2, tutorial: slotOf(programming, 'tutorial', 1) },
    csen403: { lecture: slotOf(languages, 'lecture', 1), lab: slotOf(languages, 'lab', 1) },
  };
  const choices = [
    [programming, 'lecture', assigned.csen401.lecture],
    [programming, 'tutorial', assigned.csen401.tutorial],
    [languages, 'lecture', assigned.csen403.lecture],
    [languages, 'lab', assigned.csen403.lab],
  ];
  for (const [offering, type, slot] of choices) {
    const res = await as(coordinator).put(`${draftPath(draft)}/courses/${offering.id}/slots/${type}`, { slotId: slot.id });
    if (res.status !== 200) throw new Error(`Could not choose ${type}: ${res.body.error}`);
  }
  const ready = await as(coordinator).post(`${draftPath(draft)}/ready`);
  if (ready.status !== 200) throw new Error(`Could not mark the schedule ready: ${ready.body.error}`);

  return { ...scene, assigned };
}

// The body of a request to change one of the student's slots.
const requestFor = (course, type, slot, note) => ({
  courseId: course.id,
  componentType: type,
  currentSlotId: slot.id,
  ...(note !== undefined && { note }),
});

const BASE = '/api/slot-change-requests';

module.exports = { as, makeScene, makeReadyScene, requestFor, seatsTaken, draftPath, BASE };
