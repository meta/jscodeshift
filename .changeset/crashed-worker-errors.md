---
"jscodeshift": patch
---

Count files as errors when a worker exits before processing them

If the transform couldn't be loaded, for example because of a syntax error, jscodeshift reported `0 errors` and `--fail-on-error` returned exit code 0.
