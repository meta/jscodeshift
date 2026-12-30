---
"jscodeshift": minor
---

Support glob patterns such as `'src/**/*.stories.js'` as paths

A pattern that the shell did not expand, because it was quoted or because the shell does not support `**`, was reported as a path that does not exist. It is now matched against the files on disk. Existing paths that contain glob characters, such as `[id].js`, are still used as they are.
