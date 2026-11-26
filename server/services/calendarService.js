const jwt = require('jsonwebtoken');
const CalendarConnection = require('../models/CalendarConnection');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const AdvisingDraft = require('../models/AdvisingDraft');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { buildScheduleEvents, UNIVERSITY_TIMEZONE } = require('../utils/calendarEvents');

// Req 116: Google Calendar through OAuth 2.0. The platform never asks for or stores a calendar password: Google
// signs the student in and returns a refresh token, which only this server uses, to manage calendar events.
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_CALENDAR_URL = 'https://www.googleapis.com/calendar/v3/calendars';
// Only events: the platform never needs to read or change the student's other calendar settings.
const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const STATE_PURPOSE = 'calendar-oauth';

const googleConfig = () => ({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  redirectUri: process.env.GOOGLE_REDIRECT_URI,
});
const isConfigured = () => Object.values(googleConfig()).every(Boolean);

function assertConfigured() {
  if (!isConfigured()) throw new AppError(503, 'Calendar synchronization is not set up on this server yet.');
}

// The OAuth `state`: a short-lived signed token naming the student, so the callback (a plain browser redirect
// without our Authorization header) knows whose account to link and cannot be forged or replayed later.
const signState = (userId) => jwt.sign({ sub: String(userId), purpose: STATE_PURPOSE }, process.env.JWT_SECRET, { expiresIn: '10m' });

function readState(state) {
  try {
    const payload = jwt.verify(String(state ?? ''), process.env.JWT_SECRET);
    if (payload.purpose !== STATE_PURPOSE) throw new Error('wrong purpose');
    return payload.sub;
  } catch {
    throw new AppError(400, 'The calendar connection link is invalid or has expired. Please try again.');
  }
}

async function googleRequest(url, { method = 'GET', accessToken, form, json } = {}) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
        ...(form && { 'Content-Type': 'application/x-www-form-urlencoded' }),
        ...(json && { 'Content-Type': 'application/json' }),
      },
      body: form ? new URLSearchParams(form).toString() : json ? JSON.stringify(json) : undefined,
    });
  } catch {
    throw new AppError(502, 'Could not reach Google Calendar. Please try again.');
  }
  return response;
}

const readJson = async (response) => {
  try {
    return await response.json();
  } catch {
    return {};
  }
};

async function getStatus(user) {
  const connection = await CalendarConnection.findOne({ user: user._id });
  return {
    configured: isConfigured(),
    provider: 'google',
    connected: Boolean(connection),
    connectedAt: connection?.createdAt ?? null,
    lastSyncedAt: connection?.lastSyncedAt ?? null,
    eventCount: connection?.syncedEventIds.length ?? 0,
  };
}

// Where the student's browser goes to sign in to Google and allow access to their calendar events.
function getAuthorizationUrl(user) {
  assertConfigured();
  const { clientId, redirectUri } = googleConfig();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPE,
    access_type: 'offline', // a refresh token, so later syncs need no new sign-in
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: signState(user._id),
  });
  return `${GOOGLE_AUTH_URL}?${params}`;
}

// Google sent the student back with a one-time code: exchange it for tokens and keep only the refresh token.
async function completeAuthorization({ code, state, error }) {
  const userId = readState(state);
  if (error) throw new AppError(400, 'Calendar access was not granted.');
  if (typeof code !== 'string' || !code) throw new AppError(400, 'Google did not return an authorization code.');
  assertConfigured();
  const { clientId, clientSecret, redirectUri } = googleConfig();
  const response = await googleRequest(GOOGLE_TOKEN_URL, {
    method: 'POST',
    form: { code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' },
  });
  const tokens = await readJson(response);
  if (!response.ok || !tokens.refresh_token) {
    throw new AppError(502, 'Google did not allow the calendar connection. Please try again.');
  }
  await CalendarConnection.findOneAndUpdate(
    { user: userId },
    { $set: { provider: 'google', refreshToken: tokens.refresh_token }, $setOnInsert: { syncedEventIds: [] } },
    { upsert: true, new: true },
  );
}

async function accessTokenFor(connection) {
  const { clientId, clientSecret } = googleConfig();
  const response = await googleRequest(GOOGLE_TOKEN_URL, {
    method: 'POST',
    form: { refresh_token: connection.refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token' },
  });
  const tokens = await readJson(response);
  if (!response.ok || !tokens.access_token) {
    throw new AppError(409, 'Your Google Calendar connection has expired. Disconnect it and connect again.');
  }
  return tokens.access_token;
}

const SCHEDULE_POPULATE = [
  { path: 'academicTerm', select: 'season academicYear termStart teachingStart teachingEnd' },
  {
    path: 'entries.offering',
    select: 'course slots instructors',
    populate: [
      { path: 'course', select: 'code name' },
      { path: 'instructors', select: 'fullName' },
    ],
  },
];

const slotDto = (slot) =>
  slot ? { day: slot.day, startTime: slot.startTime, endTime: slot.endTime, room: slot.room, groupNumber: slot.groupNumber } : null;

const latestByTermStart = (items) =>
  items.reduce((a, b) => ((b.academicTerm?.termStart ?? 0) > (a.academicTerm?.termStart ?? 0) ? b : a));

// An Advising Student's processed schedule is their advising schedule once processed (Req 81), in the latest term.
// A schedule still in draft or awaiting the student's review is not final, so it is never synchronized.
async function processedAdvisingScheduleOf(studentId) {
  const drafts = await AdvisingDraft.find({ student: studentId, status: 'Processed' }).populate([
    { path: 'academicTerm', select: 'termStart teachingStart teachingEnd' },
    { path: 'courses.course', select: 'code name' },
    { path: 'courses.offering', select: 'slots instructors', populate: { path: 'instructors', select: 'fullName' } },
  ]);
  if (drafts.length === 0) return null;
  const latest = latestByTermStart(drafts);
  if (!latest.academicTerm) return null;

  const courses = latest.courses
    .filter((entry) => entry.course && entry.offering)
    .map(({ course, offering, slots }) => {
      const chosen = slots.map((id) => offering.slots.id(id)).filter(Boolean);
      const ofType = (type) => slotDto(chosen.find((slot) => slot.type === type));
      return {
        code: course.code,
        name: course.name,
        instructors: (offering.instructors ?? []).filter(Boolean).map((instructor) => instructor.fullName),
        lecture: ofType('lecture'),
        tutorial: ofType('tutorial'),
        lab: ofType('lab'),
      };
    });
  const { teachingStart, teachingEnd } = latest.academicTerm;
  return { courses, teachingStart, teachingEnd };
}

// The student's processed schedule, as the courses and the teaching period the events are built from: a Normal
// Student's assigned standard group, or an Advising Student's processed advising schedule, in the latest term.
// Null when there is none.
async function processedScheduleOf(user) {
  if (user.role === ROLES.ADVISING_STUDENT) return processedAdvisingScheduleOf(user._id);
  const studentId = user._id;
  const assignments = await ScheduleAssignment.find({ student: studentId }).populate('academicTerm', 'termStart');
  if (assignments.length === 0) return null;
  const latest = latestByTermStart(assignments);
  const template = await ScheduleTemplate.findById(latest.template).populate(SCHEDULE_POPULATE);
  if (!template?.academicTerm) return null;

  const slotOf = (offering, id) => slotDto(id && offering.slots.id(id));
  const courses = template.entries
    .filter((entry) => entry.offering?.course)
    .map(({ offering, lectureSlot, tutorialSlot, labSlot }) => ({
      code: offering.course.code,
      name: offering.course.name,
      instructors: (offering.instructors ?? []).filter(Boolean).map((instructor) => instructor.fullName),
      lecture: slotOf(offering, lectureSlot),
      tutorial: slotOf(offering, tutorialSlot),
      lab: slotOf(offering, labSlot),
    }));
  const { teachingStart, teachingEnd } = template.academicTerm;
  return { courses, teachingStart, teachingEnd };
}

const eventsUrl = (connection, id) =>
  `${GOOGLE_CALENDAR_URL}/${encodeURIComponent(connection.calendarId)}/events${id ? `/${encodeURIComponent(id)}` : ''}`;

// Req 116: replace the events of the last sync with one recurring event per lecture, tutorial and lab of the
// processed schedule, for the teaching period, in the university's time zone.
async function synchronize(user) {
  assertConfigured();
  const connection = await CalendarConnection.findOne({ user: user._id }).select('+refreshToken');
  if (!connection) throw new AppError(409, 'Connect your Google Calendar first.');
  const schedule = await processedScheduleOf(user);
  if (!schedule || schedule.courses.length === 0) {
    throw new AppError(409, 'You have no processed schedule to synchronize yet.');
  }
  const events = buildScheduleEvents(schedule, UNIVERSITY_TIMEZONE);
  const accessToken = await accessTokenFor(connection);

  // Remove the previous copies first. An event the student already deleted (404/410) is simply gone.
  for (const id of connection.syncedEventIds) {
    const response = await googleRequest(eventsUrl(connection, id), { method: 'DELETE', accessToken });
    if (!response.ok && ![404, 410].includes(response.status)) {
      throw new AppError(502, 'Google Calendar did not accept the update. Please try again.');
    }
  }
  connection.syncedEventIds = [];

  // Whatever is created is remembered even if a later event fails, so the next sync replaces it too.
  try {
    for (const event of events) {
      const response = await googleRequest(eventsUrl(connection), { method: 'POST', accessToken, json: event });
      const created = await readJson(response);
      if (!response.ok || !created.id) throw new AppError(502, 'Google Calendar did not accept the update. Please try again.');
      connection.syncedEventIds.push(created.id);
    }
    connection.lastSyncedAt = new Date();
  } finally {
    await connection.save();
  }
  return { eventCount: connection.syncedEventIds.length, lastSyncedAt: connection.lastSyncedAt };
}

// Unlink the calendar: Google is asked to revoke the token (best effort), and the platform forgets it. Events
// already in the calendar stay there; they belong to the student now.
async function disconnect(user) {
  const connection = await CalendarConnection.findOne({ user: user._id }).select('+refreshToken');
  if (!connection) return;
  try {
    await fetch(`${GOOGLE_REVOKE_URL}?${new URLSearchParams({ token: connection.refreshToken })}`, { method: 'POST' });
  } catch {
    // The token is forgotten here either way.
  }
  await CalendarConnection.deleteOne({ _id: connection._id });
}

module.exports = { getStatus, getAuthorizationUrl, completeAuthorization, synchronize, disconnect, GOOGLE_SCOPE };
