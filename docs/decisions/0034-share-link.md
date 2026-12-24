# 0034: How a result is packed into a link

A link is one byte with the number of the format, then deflated JSON, in base64url. The JSON has no field names: every text is once in a table, fixed words are numbers, and the order of the fields is fixed. `reaches-large.json` has 52,591 bytes as JSON and 1,660 characters as a link.

A new word goes to the end of its list. Any other change of the result needs a new format number, because old links stay in old comments.

When a result does not fit into 8 KB:

1. Call sites are left out from the weakest: not matched, no path, by name, exact.
2. If fewer than five strong call sites fit, the other lists are cut first: changed places that no kept call site needs, then types, dependencies, powers and what was not read.
3. If nothing fits, there is no link.

`shortened` is true when anything was left out. Counts that are made from a shortened result are then too low, so the report page has to show `total` and must not repeat the sentence of the comment as if it had all call sites.

Texts over 1,024 characters are cut, because the schema allows no more.
