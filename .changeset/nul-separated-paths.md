---
"jscodeshift": minor
---

Add `--stdin0` to read NUL-separated paths from commands such as `git ls-files -z` and `find -print0`, preserving newlines in filenames.
