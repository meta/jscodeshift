---
'jscodeshift': patch
---

Support transforms that call `api.report()` in the test utilities. Test runs discard report messages while still returning and checking the transformed source.
