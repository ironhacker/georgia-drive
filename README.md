# Georgia Drive: a free VR driving lesson simulator

**[Start driving](https://ironhacker.github.io/georgia-drive/)** or [send it to your Quest](https://www.oculus.com/open_url/?url=https%3A%2F%2Fironhacker.github.io%2Fgeorgia-drive%2F) from a phone or computer. [Read about it](https://ironhacker.github.io/georgia-drive/about/).

![Driver's view of a street with a stop sign ahead](public/share.jpg)

A driving lesson for new drivers on Meta Quest 3 that runs in the headset's browser. It also works with a keyboard or on a phone.
Lessons: a two-way stop (stop at the line, look, yield, pull out) parking (pull in, back in, parallel), and maneuvers (straight-line backing, turnabout).

## Controls
| | Quest | Keyboard |
|---|---|---|
| Steer | Squeeze the grips to hold and turn the wheel, or use either thumbstick | A / D |
| Gas, brake | Right trigger, left trigger | W, S |
| Signal left, right | X, A | Q, E |
| Look | Turn your head | Hold J / L, or drag |
| Reverse (parking, maneuvers) | Click a thumbstick | R |
| Park, to finish (parking, maneuvers) | Hold a thumbstick in for 1 second | P |
| Recenter view, leave lesson | Y, B | –, Esc |

## Run it
`npm install`, then `npm run dev`. `npm test` runs scripted drives that check every rule.

To test on a USB-connected Quest: `adb reverse tcp:5173 tcp:5173`, then open `http://localhost:5173` in the Quest browser.
VR needs `localhost` or HTTPS.

## Publish it
On GitHub, set **Settings > Pages > Source** to **GitHub Actions**. Every push to `main` is tested and published.

## Check the rules before relying on them
The rule summaries in `src/sim/rules.ts` came from search excerpts, not the official text. Compare each with the
Georgia Code and the current DDS Drivers Manual, then set `confirmed: true` to remove its asterisk in the review.

| Check | Judged as | Source |
|---|---|---|
| Full stop | Speed reaches zero with the bumper no more than about 13 ft behind the line | § 40-6-72(b) |
| Yield | No main-road driver needs to brake harder than 2 m/s² for you | § 40-6-72(b); the threshold is ours |
| Signal | On continuously for 100 ft before the main road | § 40-6-123 (secondary sources) |
| Speed | Over the limit by more than 2 mph for one second | § 40-6-181; the margin is ours |
| Lane | Not over the center line or right edge | §§ 40-6-40, 40-6-120 |
| Distance from curb | 12 inches or less, right wheels, two-way road. The road test allows 18 | § 40-6-200, DDS road test page |
| Look before backing | Head turned 60° or more within 3 seconds of backing | § 40-6-240; the test is ours |
| Straight-line backing | About 50 ft in reverse, under 5 mph, never more than 7° off straight, looking back. The road test allows up to 10 mph | [DDS road test page](https://dds.georgia.gov/node/33631); lane width and angle are ours |
| Turnabout | Facing the other way on the right side, in three moves, no curbs touched | DDS road test page; street width is ours |
| Look left, right, left | Head turned 35° or more each way | Safe-driving habit |

This is practice, not a replacement for supervised driving. It does not reproduce the DDS road test score.

## Code
`src/sim` is the lesson: car physics, traffic, rule checks and coach, with no graphics. `src/view` draws it.

## Updates

Every push to `main` is published with a version number (the commit count), shown on the menu. An open game looks for a newer one while its menu is up and offers an "Update ready" button.
