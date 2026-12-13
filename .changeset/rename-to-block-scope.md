---
"jscodeshift": patch
---

Fix `renameTo` ignoring the block scope of `let` and `const`

Renaming a variable no longer renames a `let`, `const` or class with the same name that shadows it in a nested block, a loop or a `switch`, and renaming a block scoped variable only renames its occurrences inside that block.
