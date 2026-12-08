# Data set insert attempts — design notes

Design notes moved out of CLAUDE.md (#563). Read this before changing the service; CLAUDE.md keeps only the rules every change must follow. History is in CHANGELOG.md.

## Files

What CLAUDE.md's Project Structure said about these files before #563 trimmed it to one line each.

```
    │   ├── DatasetInsertAttemptService.ts   # Each insert's InsertAttempts/insertAttempt-<ts>/insertAttemptSummary-<ts>.json (#469): outcome, rollback, all-or-none, counts, org; written wx beside the results file, read back as untrusted JSON (no link followed) into the data set row's status (succeeded/partial/failed/cancelled/unknown); fs and path only
```

## A summary without an insert of the data set (#810)

`writeAttemptSummary(datasetFolderPath, summary)` writes a summary for a run that was not `CollectionsApiService`'s: the Treecipe Adapter's update or insert, whose adapted data set should show how the run that made it ended. The attempt folder is named from `summary.startedAt` in UTC as every attempt folder is, the file is written `wx` through no link, and the method answers `false` rather than throw (the run already happened; its notification must still be shown). Such a summary carries `adapterStep` (`adapterUpdate` | `adapterInsert`); any other value is dropped on read, and an ordinary insert carries none. There is no results file in that folder: the run's own files are named in the data set's `datasetSource.json`.

