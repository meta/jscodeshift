---
"jscodeshift": patch
---

Fix `insertImportDeclaration` doing nothing when called on the collection returned by `j(source)`

The root collection holds a `File` node, but the import was only inserted into `Program` nodes. It is now inserted into the program of a `File` as well.
