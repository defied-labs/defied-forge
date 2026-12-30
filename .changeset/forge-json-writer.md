---
"@defied/forge-cli": patch
---

`forge generate` says when another version of Forge wrote `forge.json`: some files may differ from the original project. It generates the project anyway. A file with a newer format version is still refused, and the message now says to update Forge.

`forge.json` may have a `$schema` key, so editors can check it against the published JSON Schema. That schema no longer lists `ui` as required: the CLI never did.
