# Agent Autopsy

[Interactive incident](https://agent-autopsy.ababiltechnology.com/) · [Compare eight reports](https://agent-autopsy.ababiltechnology.com/measure.html) · [Narrated demo](https://agent-autopsy.ababiltechnology.com/Agent-Autopsy-Demo.mp4)

## Reproduce the findings

Open web/index.html for the recorded incident or web/measure.html for the follow-up. The recording is hosted separately to keep the source archive small. The static version of the experiment works offline with the supplied data. On the hosted site, choose **Run 24 trials** to repeat inference. The browser downloads FLAN-T5 Small, Transformers.js and the Sentry browser SDK. No credentials are needed.

With Node.js 22.14 or newer, run these commands in the extracted directory. No packages are needed for these three checks.

```sh
node verify-study.cjs
node --test study.test.cjs tests.cjs stress.test.cjs
node stress.cjs
```

The first command recomputes labels from token scores, checks the sources, step sequence, usage and timings, and replays all 24 decisions. It checks internal consistency. It cannot authenticate measurements. To inspect another export, give its JSON path as an argument. The test suite includes mutation checks against corrupted measurements. The third command uses a reviewer fixed at PASS, independently of model inference.

## Three kinds of evidence

1. **Original incident.** The two original traces were recorded in Sentry. Four dashboard crops are included in web/. The first cache key used build and suite. Frankfurt reused Dubai’s result. Adding the region restored the correct result but the model still approved 31 failures. A separate release rule stopped the build.
2. **Option order.** evidence.json contains measured steps from 24 browser runs with a custom in-memory Sentry transport. We compared results to the SDK’s serialized spans. No private identifiers or raw envelopes are included. Each example has 200 observations per region. Dubai stays clean. The eight Frankfurt failure counts are 0, 1, 2, 10, 31, 100, 199 and 200. For each count we rotate execution order across three variants. The first two use a scoped cache, a model veto and a count rule. Only the Frankfurt options change. The third keeps the model’s suite choice, removes both review calls and uses the standalone audit policy. Each model call selects one token from a constrained set. The timer covers agent orchestration through the release decision, excluding download, warm-up and SDK flush.
3. **Stress test.** The fixed reviewer isolates release logic for 201 failure counts. These are synthetic reports. The exercise measures policy behavior, not real-world reliability, accuracy on other models or the quality of upstream tests.

## Recreate the two dashboard traces privately

Run `node lab.cjs` and open the loopback address it prints. Select the regional example and warm up the model. Use only a Sentry project you control. Enter its project DSN privately and choose the send action only if you want to generate telemetry in that project. Verify both trace IDs in Sentry before describing a run as delivered. The optional Node provider in live.cjs uses a separate model and requires its own configuration and @sentry/node dependency. It is not needed for reproduction.

## Run the release checker in CI

With the supplied build and region policy, pipe the appropriate CSV into the Node script.

```sh
node ci/release-check.cjs < ci/pass.csv
node ci/release-check.cjs < ci/hold.csv
```

Exit 0 means the policy passed. Exit 1 holds a release. Exit 2 indicates invalid input. Generate a new policy from the main site's build checker for a different suite or regions. This assumes trusted report producers. It cannot deploy software.

## Sources

- [Sentry manual instrumentation](https://docs.sentry.io/platforms/javascript/guides/node/agent-tracing/manual-instrumentation/)
- [Quantized FLAN-T5 Small](https://huggingface.co/Xenova/flan-t5-small) and [Transformers.js](https://github.com/huggingface/transformers.js)
- [Pezeshkpour and Hruschka, NAACL Findings 2024](https://aclanthology.org/2024.findings-naacl.130/) inspired the answer-order experiment.
- Original code is provided under the included license. Third-party software, model and dashboard captures retain their respective rights.

