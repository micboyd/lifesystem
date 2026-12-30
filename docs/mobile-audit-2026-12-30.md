# Mobile audit: Fitness and Nutrition, 2026-12-30

Every Fitness and Nutrition tab, plus most of their drawers and the strength logger, checked at 375px on real data with saving blocked. Main screens were checked again at 320px after the fixes, and four desktop screens at 1280px. Earlier audits are in `mobile-audit.md`.

Result: no page scrolls sideways at 320px or 375px. Types are clean, all 1,039 tests pass, and lint shows the same 84 problems as before.

## Broken, now fixed

| Where | Problem | Fix |
|---|---|---|
| Meals, Plans | Once one existed, a phone had no way to add or import another | "New meal" / "New plan" sit beside search; Import is in the ⋯ menu |
| Plans | Showed 240 g protein for a plan revised to 200 g | Shows the revised targets |

## Harder to use than it should be, now fixed

| Where | Problem | Fix |
|---|---|---|
| Every library | Five stacked rows of controls; tick boxes squeezed the names | Search and add share a row; tick boxes and the selection bar appear after "Select", so rows don't move as you tick; names wrap |
| Session drawer | The location list pushed the session down the screen | One row with "Change" |
| Nutrition tabs | "Plans" was off the screen | "Shopping list" is "Shopping" on phones |
| Nutrition planner | The day started far down the page | Repeated buttons and today's figures removed above it; the day card has the figures |
| Fitness planner | Buttons used a row of their own; names were clipped | Buttons sit beside the title; names take two lines |
| Strength logger | Only two exercises fitted; the current one's outline was cut off | Exercises get the full width |
| Cook | Rows were cramped | "Make on the day" sits under the meal name |
| Week bar, plan dates | Dates were cut off | Shorter dates and tighter spacing |
| Session steps | Headings and times were faint and tiny | Darker and larger |
| Small buttons | Some were hard to tap | Larger tap areas on Macros, meal types, date Clear, bring-list ideas and Coach summaries |

## Shared parts

`Library`, `LibraryToolbar`, `Blok`, `SectionNav`, `DatePicker` and `WeekBar` changed, so other pages change too. Notes, Birthdays, Walking and Goals were checked for sideways scroll at 320px; only Notes was looked at.

## Left as they are

- The Garmin panels still sit above the steps in a conditioning session.
- One-line descriptions in the conditioning library, and the longest plan summary, are still cut short.

## Not checked

- A real phone: the keyboard, notch and touch feel.
- Saving, because saves were blocked.
- Money pages, which share some of these parts.
