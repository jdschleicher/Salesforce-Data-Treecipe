# Recipe faker catalog — design notes

`RecipeFakerCatalog` is the list the Recipe Cockpit's **Faker?** button offers for a field (#734): about eighty-five fixed faker expressions, each written for both backends, the Salesforce `<type>` values it can fill, and the words in a field's name it suits. It imports nothing, so it sits at layer 0 and the panel bundles it.

## Why every entry has both backends

A recipe is written for one backend, and the list shows only that backend's expression. An entry that only one backend had would appear for some cards and not others, so the catalog holds an entry only when both have it. `tests/RecipeFakerCatalog.test.ts` runs every faker-js expression through the real `FakerJSRecipeProcessor` and renders every snowfakery expression with PyYAML, Jinja and Faker (snowfakery is not installed in CI, as in `RecipeFieldConstraint`'s contract), then checks each value against a rule for every `<type>` the entry lists. A `<type>` with no rule fails the test, so an entry cannot claim a type nobody checked.

snowfakery reads `fake.city` (no parentheses) as a call. The test's `fake` does the same, so a bare name and a call with arguments are both checked as snowfakery runs them.

## Why the panel posts only an id

The expression a pick puts in ✎'s box goes through **Save** and the writer's checks like a typed one, so the panel never needs to post an expression. For an example it posts the entry's id and the field's names; the host finds the entry here (`findEntry` takes only a string that names one, never a prototype key) and runs the catalog's expression, never one the panel chose.

## Why Checkbox has entries (#784)

#734 left a Checkbox field with no entry. #784 added True or false and two weighted ones. faker-js writes `faker.datatype.boolean(…)` as the backend's default does. snowfakery's `random_choice` picks one of its arguments with equal chance, so 80% is four `"true"` and one `"false"`. The contract test's Jinja environment defines `random_choice` the same way.

An entry stands in for a function only one backend has only when the other's value is the same kind: Python Faker has no middle name, so snowfakery's Middle name is `fake.first_name`.

## Ranking

`rankForField` lists only entries for the field's `<type>`. A field's api name and label are split into lower-case words (at `__`, `_` and case changes; the `__c` suffix dropped), and an entry whose keyword appears in either is **Suggested**, most matches first, ties in catalog order. A keyword of several words matches only where they follow each other ("account number"). The rest are **Other**, in catalog order. A custom geolocation component (`__Latitude__s`, `__Longitude__s`) is typed `Text` but takes only a number in range, so it gets no entry.

Out of scope (#734): ranking by the field's description or picklist values, entries with parameters the reader fills in (ranges stay with the constraints editor, #323), and a catalog the reader can extend.

## Files

```
    ├── RecipeFakerCatalog/
    │   ├── RecipeFakerCatalog.ts        # The "Faker?" list (#734): entries with both backends' expressions, types and keywords; ranking by a field's name and label; search; imports nothing
    │   └── tests/                       # RecipeFakerCatalog.test.ts: the contract, both backends; RecipeFakerCatalogRanking.test.ts: type filter, keywords, search, imports nothing
```
