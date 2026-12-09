# Pitch features: requirements and build order

Six new features for the presentation. **None is built yet.** They are not in the course requirements sheet, so the rules below are proposals for the team to agree on. Test steps describe how each one should behave once built.

Test accounts come from `npm run seed` and `npm run seed:evaluation` (see the README). All use the seed password.

| Role | Account |
|---|---|
| Administrator | `mona.ibrahim@guc.edu.eg` |
| Coordinator | `tarek.zaki@guc.edu.eg` |
| Advisor | `nadia.farouk@guc.edu.eg` |
| Advising Student | `hana.fawzy@student.guc.edu.eg` (empty draft), `omar.sameh@student.guc.edu.eg` (failed CSEN 301) |

---

## Build order

| Step | Feature | Effort (estimate) | Why here | Changes data? |
|---|---|---|---|---|
| 1 | F1 View as Student | Small | Read-only and quick, so you have something to show early | No |
| 2 | F2 Schedule Strength Meter | Small, then Medium | Highest demo value, works on the existing draft page | Only through the existing slot actions |
| 3 | F3 Graduation Time Machine | Medium | Builds the prerequisite map and the term simulator | No |
| 4 | F4 Elective Career Explorer | Small | Reuses the F3 map | No |
| 5 | F5 Policy Sandbox | Medium | Reuses the F3 simulator across all students | No |
| 6 | F6 Advisor Workload Balancer | Medium | Independent. It is the only one that changes many records at once | **Yes** |

If time runs short, F1 to F3 make a complete demo. F5 cannot be built before F3. The build order is not the demo order.

**Demo order:** F1 → F6 → F2 → F4 → F3 → F5.

**Rules for all six**
- The server enforces who may open each feature, as it does for existing pages.
- Calculations are plain rules that can be explained, with no language model.
- One branch per feature, tested and approved before merging.
- After each merge, recheck the existing pages it touches.

---

## F1. View as Student

### Stakeholders
| Role | Can | Cannot |
|---|---|---|
| Administrator | Preview a term for any major and semester | Change anything from the preview |
| Students, Advisor, Coordinator | Nothing new | Open the preview |

Students benefit because mistakes are caught before they see the term.

### What is wanted
Before publishing, the Administrator picks a term, a major (CS or DMET) and a semester, and sees the offerings that group would get.

- Show each course with its lecture, tutorial and lab groups, times, rooms and remaining seats.
- Two views: **Published now** and **After publishing** (includes unpublished offerings, clearly marked).
- Warn about: no offering for a course recommended for that semester and season, a missing slot type that the team agrees is required, full groups.
- It is a preview for a *group*, not one student. Say on the page that a student's own prerequisites and records can narrow the list further.
- It never signs in as a student or shows student data.

### How to test
1. Sign in as the Administrator and open **Course offerings**, then **View as Student**.
2. Choose Winter 2026/2027, CS, semester 3. The published offerings for that group appear.
3. Unpublish one offering that is safe to unpublish. It leaves **Published now** and stays in **After publishing**, marked unpublished.
4. Choose DMET. The list changes to DMET's eligible offerings.
5. Sign in as the Coordinator. The preview is not in the menu and its address shows Home.

---

## F2. Schedule Strength Meter

### Stakeholders
| Role | Can | Cannot |
|---|---|---|
| Advisor, Coordinator | See the rating and suggestions while editing a draft | Be blocked by it |
| Advising Student | Benefit from a better schedule | See the meter (first version) |
| Administrator | Nothing new | Edit drafts |

### What is wanted
A password-strength style bar on the draft page that updates after every change and says what is weak and how to improve it.

- Checks: a free day from Saturday to Thursday (besides Friday), gaps between classes, heavy days, early starts and late finishes, the student's preferences, unused allowed hours.
- The student's preferences count more than general checks, in their priority order. A general check never contradicts a preference.
- Levels: Weak, Fair, Good, Strong. Show text as well as colour.
- It only advises. **Validation issues** still decide what is allowed.
- An unfinished draft shows "Incomplete" instead of a high score.
- Proposed thresholds, to agree on: long gap = 3 hours or more; heavy day = 4 classes or more; early = starts 08:30.

**Stage 2:** suggestions that name a group to switch to, with an **Apply** button. Suggest only groups with a free seat, no clash and a better overall score. Apply uses the existing change-slot action, so capacity rules still hold.

### How to test
1. Sign in as the Advisor, open **Advising schedules** and open Hana Fawzy's draft. It shows Incomplete.
2. Add courses and groups on all six days. The meter reports no free day besides Friday.
3. Move classes so one day is empty. That warning disappears and the level rises.
4. Create a long gap. The meter names the day and the length.
5. As Hana, save a preference to avoid a day. As the Advisor, put a class on it. The meter names the unmet preference.
6. With a weak score and no validation issues, mark it ready. It is not blocked.
7. Stage 2: click **Apply**. The slot changes, seat counts update and the score rises.

---

## F3. Graduation Time Machine

### Stakeholders
| Role | Can | Cannot |
|---|---|---|
| Advising Student | Try scenarios on their own record | See other students or change records |
| Advisor, Coordinator | Try scenarios for an advising student | Save a scenario as a grade or a plan |
| Administrator, Normal Student | Nothing new | Open it |

### What is wanted
A prerequisite map marking each course **completed, current, available or locked**, plus "what if I fail this course?"

- Failing a course highlights every course that depends on it, directly or indirectly.
- Show the estimated finishing term before and after, and the difference.
- The estimate places remaining courses term by term, respecting prerequisites, offering seasons and the student's credit-hour limit. Label it an estimate.
- Include the two required electives.
- Several failures can be combined, and **Reset** returns to the real record.
- Nothing is saved.

**Later, not in the first version:** "what if I switch major (CS/DMET)?"

### How to test
1. Sign in as Omar Sameh and open the Time Machine. His completed courses match **Academic records**.
2. CSEN 301 shows as failed, and the courses that need it show as locked.
3. Choose a current or available course and click "I fail this". Its dependants highlight and the finishing term is recalculated.
4. Check one dependant against the course catalogue's prerequisites.
5. Click **Reset**. The original result returns.
6. Reload **Academic records**. Nothing changed.
7. As the Advisor, open the same student. The result matches.

---

## F4. Elective Career Explorer

### Stakeholders
| Role | Can | Cannot |
|---|---|---|
| Advising Student | Pick a career track and see matching electives | Register for a course from here |
| Advisor, Coordinator | Use it while advising | Edit the tracks (first version) |
| Normal Student | Open it only if the team decides to include them | |

The effort estimate assumes tracks are a fixed list in the code.

### What is wanted
The student picks a track such as AI or game development, and the matching electives and the courses leading to them light up on the map.

- The team defines the tracks and which of the seeded electives belong to each. This is **our own mapping, not official GUC advice**, and the page says so.
- Show for each elective: prerequisites, which are done, which are missing, and the seasons it is offered.
- Say that two electives are required.

### How to test
1. Sign in as Omar Sameh and open the Explorer.
2. Choose a track. Only its electives and their prerequisite chains highlight.
3. Choose another track. The highlight changes.
4. Check one elective's prerequisites and seasons against the catalogue.
5. A passed prerequisite shows as done; a failed one shows as missing.

---

## F5. Policy Sandbox

### Stakeholders
| Role | Can | Cannot |
|---|---|---|
| Coordinator | Try a rule change and see its effect on advising students | Apply the change to the real system |
| Administrator | Nothing new in the first version | |
| Students, Advisor | Nothing new | Open it |

### What is wanted
Move a rule and compare "today" with "with the change".

- First version, one rule: the credit-hour limit per term, shown as an adjustment to the standard allowance, never above 34.
- Result: how many advising students can finish within the next year now, how many with the change, and who changes group.
- Keep the probation reduction.
- Students whose limit cannot be calculated are listed separately, not counted.
- It uses the F3 estimate. It ignores seat capacity, and the page says so.
- Nothing is saved and no rule changes.

### How to test
1. Sign in as the Coordinator and open the Sandbox. With no change, "today" and "with the change" are equal.
2. Raise the limit. The number who can finish does not go down.
3. Lower it. The number does not go up.
4. Open one student who changed group and confirm the result in F3.
5. Add a course in a real draft. The real limit is unchanged.

---

## F6. Advisor Workload Balancer

### Stakeholders
| Role | Can | Cannot |
|---|---|---|
| Coordinator | Preview a balanced split, remove moves, then confirm | Assign to an inactive advisor or one outside the advising system |
| Advisor | Receive the usual notification for newly assigned students | Run the balancer |
| Advising Student | See their new advisor on their profile | Choose the advisor |
| Administrator | Nothing new | |

### What is wanted
Show each advisor's number of students, propose moves that even them out, and apply them only after confirmation.

- First version balances by **student count**.
- Unassigned advising students are placed first.
- Move as few students as possible. Counts end within one of each other.
- The preview lists every move and the counts before and after. Nothing changes until confirmed.
- Each move uses the existing assignment action, so schedules, requests, plans and advisor history are kept (Req 14) and the advisor is notified (Req 119).
- If a student's advisor changed after the preview, skip that student and report it.

**To decide:** should students with an open draft or a pending request stay where they are?

### How to test
Confirming changes the shared database. Note the current assignments first.

1. Sign in as the Coordinator, open **Advisor assignments**, and give one advisor most of the students.
2. Click **Balance**. The preview shows moves and counts, and the assignments are still unchanged.
3. Cancel. Nothing changed.
4. Balance again, remove one move and confirm. Only the listed students move.
5. Sign in as a receiving advisor. The notification is there.
6. Open a moved student. Draft, requests and plans are intact, and advisor history has a new entry.
7. Balance again when already even. It says there is nothing to move.
