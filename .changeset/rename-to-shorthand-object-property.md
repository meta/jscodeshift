---
"jscodeshift": patch
---

Fix `renameTo` changing the key of shorthand properties

With the `babylon`, `ts` and `tsx` parsers, renaming a variable used as `{ foo }` produced `{ bar }`. It now produces `{ foo: bar }`, as with the default parser.
