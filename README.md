# Agent Autopsy

**Would you release a build that passed all 200 tests?** Check the city first. Frankfurt received Dubai’s results. Fixing the cache revealed 31 failures, yet the AI reviewer still said **PASS**.

[Make three release decisions](https://agent-autopsy.ababiltechnology.com/#play) · [Watch the 92-second demo](https://youtu.be/7qC7wkNA8xA) · [Inspect two Sentry traces](https://agent-autopsy.ababiltechnology.com/#proof) · [Run the 400 checks](https://agent-autopsy.ababiltechnology.com/#lab)

![Two choices are shown beside the simulated Frankfurt incident.](docs/hero1440.jpg)

## Try it in one minute

Open [the site](https://agent-autopsy.ababiltechnology.com/) or open `web/index.html` from a downloaded copy. There is no sign-in. The three decisions, evidence and report comparisons work offline. The films are hosted separately. The recorded choices are labeled. No software is deployed by the simulation.

1. Decide whether to ship each of three builds. One clean release deserves a pass.
2. Click **Try the two fixes** and then **Fix the cache**. Compare the failure count with the model’s verdict before you enforce the rule.
3. In [Missing test](https://agent-autopsy.ababiltechnology.com/#lab) pick **Duplicate**. The row count is correct but one test ID occurs twice. Switch to **Complete** to see the check accept a clean report.
4. In [Swap A and B](https://agent-autopsy.ababiltechnology.com/measure.html), inspect the scored choices. Run 24 trials to repeat inference in a supported modern browser. This optional step downloads the model and libraries. Use the hosted site for the networked demo.

## How AI and the release rule work together

The browser runs quantized FLAN-T5 Small with Transformers.js. It scores constrained single-token answers to route the request to a suite and review regional reports. Tool calls read synthetic test results. Sentry spans separate what the model saw, what it chose and what the policy decided.

The first rule checked source and counts. The revised rule also matches a separately generated test plan against the returned build, region, suite, attempt and individual results. Missing, duplicated, skipped, unexpected and failed checks prevent release, as do incomplete runs. The rule assumes a trusted plan and trustworthy result producers. It cannot detect a dishonest producer that invents every expected pass.

| Evidence | What was measured | What it shows |
| --- | --- | --- |
| Two live Sentry traces | Baseline and repair for the Frankfurt case | A wrong cache hit and an incorrect model verdict need separate fixes. |
| 24 browser trials | Eight failure counts and three policies | Swapping the answer meanings changed 7 of 8 paired verdicts in this setup. |
| 201 offline scenarios | A reviewer fixed at PASS and 0 through 200 failures | The independent rule held all 200 failing builds and accepted the clean build. |
| 400 offline report variants | 50 clean reports and seven changes per report | The count-based check accepted 250 altered reports. The revised check held all 350 altered ones and accepted all 50 clean ones. |

These are controlled experiments with synthetic reports. They do not estimate production reliability or generalize to other models.

## Reproduce locally

Use Node.js 22.14 or later. No dependency installation, model key or Sentry account is needed for these commands.

```sh
npm test
node verify-study.cjs
node stress.cjs
node checks/compare.cjs
node checks/gate.cjs checks/receipts/clean-plan.json checks/receipts/clean.json
```

The last command prints `SHIP`. Try it again with `broken-plan.json` and `broken.json` to get `HOLD` and exit code 1. Invalid input exits 2. In a real pipeline, keep the trusted plan separate from the test worker.

To regenerate the synthetic reports, run `node checks/collect.cjs`. It runs a retry-policy test worker with intentional assertion failures, then compares all 400 reports using the original CLI. It rewrites the example files under `checks/receipts/`. Running that worker by itself will intentionally fail. The fast comparison above replays the checks in process.

## Inspect the implementation

- [AI decision scoring](inference.js) and [orchestration](engine.js)
- [Instrumentation](tracing.js), [measured trials](evidence.json) and [private trace setup](REPRODUCE.md)
- [Expected test plan](checks/plan.cjs), [independent checker](checks/gate.cjs) and [regression tests](checks/manifest.test.cjs)
- [Interactive site](web/index.html) and [answer order comparison](web/measure.html)

## Provenance

Ihtisham Ahmad built Agent Autopsy as a Sentry Agent Tracing Challenge project in December 2026. The interactive review, report integrity experiment, reproducible comparison and tests extend the original trace investigation. Codex assisted with code, tests, documentation and demo preparation. The film uses AI-assisted narration and generated cover art. The [DEV investigation](https://dev.to/ihtisham_official/31-tests-failed-my-ai-said-pass-then-i-swapped-a-and-b-fbi) includes the original screenshots.

Original code is under the [MIT license](LICENSE). Model weights, third-party software and Sentry dashboard captures retain their respective rights. No raw private telemetry or account credentials are required.

