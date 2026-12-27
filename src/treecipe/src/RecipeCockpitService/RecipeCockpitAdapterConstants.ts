/*
    The words the Treecipe Adapter tab draws (#415, #443 … #447, #556), moved out of the service so
    its panel modules can import them (#641). This file imports nothing, so nothing it brings into
    the webview can reach vscode or Node; every importer reads its names here (#671).
*/

export const RECIPE_COCKPIT_UPDATER_SEARCH_PLACEHOLDER = 'Filter by fields & objects to add';

/*
    The Adapter's two steps (#443): step 1 chooses the parent object and the WHERE for the parent
    records expected; step 2 draws the tree rooted at that parent -- it and every object whose
    lookups lead up to it -- under the filter. Moving between the steps posts nothing.
*/
export const RECIPE_COCKPIT_UPDATER_PARENT_STEP_HEADING = '1. Choose the parent object, and query for the parent records you expect';
export const RECIPE_COCKPIT_UPDATER_PARENT_SELECT_LABEL = 'Parent object';
export const RECIPE_COCKPIT_UPDATER_PARENT_WHERE_PLACEHOLDER = 'WHERE for the parent records (optional), e.g. Name LIKE \'Acme%\'';
export const RECIPE_COCKPIT_UPDATER_NEXT_LABEL = 'Next';
export const RECIPE_COCKPIT_UPDATER_STRUCTURE_STEP_HEADING_PREFIX = '2. The treecipe under ';
export const RECIPE_COCKPIT_UPDATER_CHANGE_PARENT_LABEL = 'Change parent object';
// STEP 2'S PARENT CHIP (#720): "Parent: Account · WHERE Name LIKE 'Acme%' · 12 records", THE COUNT ONCE A LOAD READ THE PARENT
export const RECIPE_COCKPIT_UPDATER_PARENT_CHIP_PREFIX = 'Parent: ';
export const RECIPE_COCKPIT_UPDATER_PARENT_CHIP_WHERE_PREFIX = 'WHERE ';
export const RECIPE_COCKPIT_UPDATER_PARENT_CHIP_EVERY_RECORD = 'every record';
export const RECIPE_COCKPIT_UPDATER_PARENT_CHIP_SEPARATOR = ' · ';
export const RECIPE_COCKPIT_UPDATER_CHANGE_PARENT_TITLE = 'Go back to step 1 to choose another parent object or WHERE. Loaded records are let go, after asking.';
export const RECIPE_COCKPIT_UPDATER_RETRIEVE_METADATA_LABEL = 'Retrieve latest metadata';
export const RECIPE_COCKPIT_UPDATER_RETRIEVING_METADATA_LABEL = 'Retrieving…';
export const RECIPE_COCKPIT_UPDATER_RETRIEVE_METADATA_TITLE = 'Retrieve the latest metadata of these objects from the sandbox or scratch org chosen in Target Org Manager, into RunArtifacts in the tree folder, and mark the fields that are new or changed in the org. Nothing in the project changes.';

// "Retrieve latest metadata" (#445), FIELDS ONLY THE ORG HOLDS (#446), "Add to data set" (#447), THE HINTS AND APPLY
export const RECIPE_COCKPIT_ADAPTER_NEW_IN_ORG_LABEL = 'new in org';
export const RECIPE_COCKPIT_ADAPTER_CHANGED_IN_ORG_LABEL = 'changed in org';
export const RECIPE_COCKPIT_ADAPTER_NOT_RETRIEVED_LABEL = 'not retrieved from the org';
// A FIELD ONLY THE ORG HOLDS IS DRAWN, NOT FILLED: FILLING IT IS #446
export const RECIPE_COCKPIT_ADAPTER_ORG_ONLY_FIELD_NOTE = 'Only in the org: this project has no file for it yet.';
// THE CARD'S RECORD TABLE HAS NO SAMPLE DIE FOR SUCH A FIELD (#721), SO ITS ROW SAYS WHY
export const RECIPE_COCKPIT_UPDATER_NO_EXPRESSION_NOTE = 'No sample die in the record table: this recipe\'s faker backend writes no expression for its type in the org. Type a value with the cell\'s pencil.';
// A LOADED TABLE'S HEADER MARK FOR A FIELD ONLY THE ORG HOLDS (#829): ITS TOOLTIP ENDS WITH WHAT THE SAMPLE DIE RUNS
export const RECIPE_COCKPIT_ADAPTER_FIELDS_WITHOUT_COLUMN_PREFIX = 'New in org, with no column in the table: ';
export const RECIPE_COCKPIT_ADAPTER_FIELD_NOT_LOADED_REASON = 'press Load records to read it';
export const RECIPE_COCKPIT_ADAPTER_COLUMN_EXPRESSION_PREFIX = 'Its sample die runs ';
// WHAT AN OBJECT'S SECTION SAYS BEFORE A LOAD (#829): ITS LOADED TABLE IS THE ONLY PLACE ITS FIELDS ARE LISTED
export const RECIPE_COCKPIT_UPDATER_NO_RECORDS_LOADED_NOTE = 'No records loaded. Press Load records.';
// A CHILD OBJECT ONLY THE ORG HOLDS IS DRAWN, NOT ADDED: ADDING IT IS #447
export const RECIPE_COCKPIT_ADAPTER_NEW_CHILD_OBJECT_LABEL = 'new child object in org';
export const RECIPE_COCKPIT_ADAPTER_NEW_CHILD_OBJECT_NOTE = 'Only in the org: this treecipe has no block for it yet.';
// ONE BUTTON FOR NEW RECORDS OF ANY OBJECT (#735): AN ORG-ONLY CHILD'S ROW READS AS A TREE OBJECT'S HEADER DOES
export const RECIPE_COCKPIT_ADAPTER_ADD_CHILD_LABEL = 'Generate new records';
export const RECIPE_COCKPIT_ADAPTER_CHILD_NOT_LOADED_REASON = 'Load records first: new child records are added under the parent records the last load read.';
export const RECIPE_COCKPIT_ADAPTER_CHILD_NO_PARENTS_REASON = 'The last load read no records of the parent object, so there is nothing to add under.';
export const RECIPE_COCKPIT_ADAPTER_CHILD_PARENT_EXCLUDED_REASON_PREFIX = 'The parent object is excluded on the Treecipe tab: ';
export const RECIPE_COCKPIT_ADAPTER_APPLY_LABEL = 'Apply retrieved files to project';
export const RECIPE_COCKPIT_ADAPTER_APPLYING_LABEL = 'Applying…';
export const RECIPE_COCKPIT_ADAPTER_APPLY_TITLE = 'Copy the field files the org changed or added into this project: a changed field over its project file, a new field into the default package directory. Asks first.';
export const RECIPE_COCKPIT_ADAPTER_APPLY_NOTHING_REASON = 'No field file is new or changed against this project, so there is nothing to apply.';

// WHY A FIELD'S BOX IS LOCKED, AND WHAT THE SUMMARY SAYS WITH NONE CHOSEN
export const RECIPE_COCKPIT_UPDATER_NO_FIELDS_CHOSEN = 'No fields chosen';
// THE CARD'S SUMMARY BEFORE ANY ROW OF ITS RECORD TABLES IS MARKED (#721)
export const RECIPE_COCKPIT_UPDATER_NO_ROWS_MARKED = 'No rows marked to update';
// A FIELD WITH A RECIPE LINE AND NO FIELD FILE (Opportunity.Name) IS TYPED BY THE LOAD'S DESCRIBE (#837); THIS NOTE WHEN THE ORG DID NOT ANSWER FOR ITS OBJECT
export const RECIPE_COCKPIT_UPDATER_UNCONFIRMED_FIELD_NOTE = 'the org did not confirm this field, so it takes any text';
// THE SAME, ON A RECORD TABLE'S COLUMN HEADER, WHOSE TITLE CARRIES THE NOTE
export const RECIPE_COCKPIT_UPDATER_UNCONFIRMED_COLUMN_LABEL = 'not confirmed';
export const RECIPE_COCKPIT_UPDATER_RECORD_TYPE_REASON = 'the record type is not changed here';
export const RECIPE_COCKPIT_UPDATER_LOOKUP_REASON = 'a lookup points to another record, which the Adapter does not change';
export const RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON = 'Salesforce sets this field\'s value';
export const RECIPE_COCKPIT_UPDATER_FORMULA_REASON = 'a formula: Salesforce calculates its value';
// WHAT THE ORG'S DESCRIBE SAYS THIS USER CANNOT DO TO THE FIELD (#837): CHANGE IT ON A LOADED RECORD, OR SET IT ON A NEW ONE
export const RECIPE_COCKPIT_UPDATER_NOT_UPDATEABLE_REASON = 'the org does not let this user change it';
export const RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON = 'the org does not let this user set it on a new record';
// AN AUTO NUMBER OR A ROLL-UP SUMMARY IS COMPUTED BY THE ORG, SO AN UPDATE OF IT FAILS; A FORMULA IS TOO, BUT THE WRAPPER DOES NOT RECORD ONE
export const RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_FIELD_TYPES = ['AutoNumber', 'Summary'];

// THE UPDATER'S LOAD (#416): THE TREE'S EXISTING RECORDS, READ FROM THE SANDBOX TARGET ORG MANAGER HAS SELECTED
export const RECIPE_COCKPIT_UPDATER_LOAD_LABEL = 'Load records';
export const RECIPE_COCKPIT_UPDATER_LOADING_LABEL = 'Loading…';
export const RECIPE_COCKPIT_UPDATER_WHERE_PLACEHOLDER = 'WHERE (optional), e.g. CreatedDate = LAST_N_DAYS:30';
// AN OBJECT'S RECORD TABLE (#720): ITS PAGES, AND THE RECIPE FIELDS THE ORG WOULD NOT ANSWER WITH
export const RECIPE_COCKPIT_UPDATER_PREVIOUS_PAGE_LABEL = 'Previous';
export const RECIPE_COCKPIT_UPDATER_NEXT_PAGE_LABEL = 'Next';
export const RECIPE_COCKPIT_UPDATER_UNREAD_FIELDS_REASON = 'the org does not have it, or does not let this user read it. Check the field and its field-level security in the org, then load again.';
export const RECIPE_COCKPIT_UPDATER_NO_RECORDS_LOADED_REASON = 'The last load read 0 records: change the parent\'s WHERE in step 1, or the WHERE under an object, and load again.';

// "Edit existing records" (#721): THE TABLE'S HEADING, ITS BUTTONS' GLYPHS AND WHY UPDATE HAS NOTHING TO WRITE YET
export const RECIPE_COCKPIT_UPDATER_EDIT_HEADING = 'Edit existing records';
// "Generate new records" (#722, #735): THE BUTTON ON THE HEADER OF EVERY OBJECT BELOW THE CHOSEN PARENT, WHICH SWITCHES ITS SECTION TO THE GENERATE VIEW AND BACK
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL = 'Generate new records';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_TITLE = 'Show the fields to generate new records of this object with, under the loaded records it looks up to. Press again to go back to its loaded records.';
// THE CHOICE OF WHICH LOADED OBJECT NEW RECORDS GO UNDER, SHOWN ONLY FOR AN OBJECT WITH TWO OR MORE LOOKUPS TO OBJECTS OF THE LOAD (#735)
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNDER_LABEL = 'Under';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATE_LABEL = 'Generate records';
// A LOOKUP ON A NEW RECORD IS NEVER TYPED OR GENERATED: THE ONE TO THE LOADED RECORD ABOVE IS THAT RECORD'S Id
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_LOOKUP_REASON = 'a lookup: the one to the loaded record above is set to that record\'s Id, and any other is left empty';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATING_LABEL = 'Generating…';
// THE INSERT OF THE RECORDS PREVIEWED (#725): ONLY THOSE, INTO THE SANDBOX THEY WERE GENERATED UNDER
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL = 'Insert records';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERTING_LABEL = 'Inserting…';
// THE SAME BUTTON FOR A PREVIEW MADE WITH THE PARENTS IT NEEDS FIRST (#751)
export const RECIPE_COCKPIT_UPDATER_PREREQUISITES_INSERT_TITLE = 'Insert the records previewed below, the objects created first before this one, in the sandbox or scratch org they were loaded from. If any record is refused, every record of the run is deleted again. You are asked to confirm first.';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_TITLE = 'Insert the records previewed below under the loaded records, in the sandbox or scratch org they were loaded from. You are asked to confirm first.';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NO_PREVIEW_REASON = 'Generate records first: only the records previewed here are inserted.';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_PREVIEW_NOTE = 'A preview only: nothing is written to the org or the recipe file.';
// A FIELD THE LAST LOAD LEFT OUT OF ITS QUERY (#720) CANNOT BE FILLED ON A NEW RECORD EITHER: THE ORG DOES NOT HAVE IT, OR DOES NOT LET THIS USER SEE IT
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON = 'the last load did not read it: the org does not have it, or does not let this user read it';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOT_LOADED_REASON = 'Load records first: new records are added under the records a load read.';
// THE TICKS START AS THE TREECIPE TAB'S (#820), COPIED: CHANGING THEM HERE NEVER CHANGES THE CARD'S SELECTION OR THE RECIPE
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESET_TICKS_LABEL = 'Reset to Treecipe selection';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESET_TICKS_TITLE = 'Tick the fields the Treecipe tab has ticked for this object again, and untick the rest. A field with nothing to generate from stays unticked. The Treecipe tab and the recipe are not changed.';
// "Tag with parent name" (#820): EACH NEW RECORD'S Name STARTS WITH THE NAME OF THE LOADED TOP PARENT IT SITS UNDER
// GENERATE NEW RECORDS' TWO FIELD SECTIONS (#831)
export const RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_HEADING = 'Fields to fill';
export const RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_NONE_NOTE = 'No field is chosen. Tick a field under Other fields.';
export const RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_REQUIRED_PREFIX = 'Required and not filled: ';
export const RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_REQUIRED_TITLE_PREFIX = 'Tick ';
export const RECIPE_COCKPIT_UPDATER_OTHER_FIELDS_HEADING = 'Other fields';
export const RECIPE_COCKPIT_UPDATER_OTHER_FIELDS_HELD_OPEN_BY_NONE_TITLE = 'Open while no field is chosen';
export const RECIPE_COCKPIT_UPDATER_OTHER_FIELDS_HELD_OPEN_BY_FILTER_TITLE = 'Open while the filter shows only the fields it found';

export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_TAG_LABEL = 'Tag with parent name';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_TAG_TITLE = 'Start each new record\'s Name with the Name of the loaded top parent it sits under, for this object and every object created first. An object whose Name is read only is not tagged; the confirmation lists which are.';
// WHY NO NEW RECORD CAN GO UNDER THE CHOSEN PARENT (#735), OR WHY THE PREVIEW CANNOT BE INSERTED: EACH NAMES THE OBJECTS OR LOOKUPS, AND THE PANEL AND THE HOST SAY THE SAME
export class NewRecordsReason {
    static describeNoParents(objectApiName: string, parentObjectApiName: string): string {
        return 'The last load read no ' + parentObjectApiName + ' records, so there is nothing to add ' + objectApiName + ' records under.';
    }
    static describeParentNotRead(objectApiName: string, parentObjectApiName: string): string {
        return 'The last load could not read the ' + parentObjectApiName + ' records, so there is nothing to add ' + objectApiName + ' records under. Its section says why.';
    }
    static describePreviewUnderOtherLookup(previewLookupFieldApiName: string, chosenLookupFieldApiName: string): string {
        return 'The preview is under ' + previewLookupFieldApiName + ', and Under now names ' + chosenLookupFieldApiName + '. Generate records again, or choose ' + previewLookupFieldApiName + '.';
    }
}
// THE PARENTS AN OBJECT'S NEW RECORDS NEED FIRST (#751): THE BLOCK THAT LISTS THEM IN Generate new records, EACH WITH A COUNT
export const RECIPE_COCKPIT_UPDATER_PREREQUISITES_HEADING = 'Created first';
export const RECIPE_COCKPIT_UPDATER_PREREQUISITES_NOTE = 'Generate records makes these too, parents first, each with the fields its own Generate new records starts ticked and every field it requires.';
// EACH OBJECT CREATED FIRST (#838): WHICH LOOKUP ITS COUNT IS PER RECORD OF, AND THE OPTION FOR NONE, WHEN NO LOOKUP OF IT IS NEEDED
export const RECIPE_COCKPIT_UPDATER_PREREQUISITE_UNDER_LABEL = 'Under';
export const RECIPE_COCKPIT_UPDATER_PREREQUISITE_UNDER_NONE_LABEL = 'No parent: the count is in all';
export const RECIPE_COCKPIT_UPDATER_PREREQUISITES_COUNT_NOTE = 'Type a whole number of one or more in each count to see how many records Generate records makes.';
// HOW MANY NEW RECORDS ONE RUN OR ONE BLOCK GENERATES AT MOST: AS MANY AS A LOAD READS. THE ROUTER AND THE GENERATE RUN BOTH HOLD A RUN TO IT
export const RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT = 50000;
export class PrerequisiteStepsText {
    // "= 6 records": A STEP'S TOTAL BESIDE ITS COUNT
    static describeStepTotal(recordCount: number): string {
        return '= ' + recordCount + ' ' + ( recordCount === 1 ? 'record' : 'records' );
    }
    // "Generate records makes 8 records in all: 1 Opportunity, 1 Project__c, 6 Task__c."
    static describeRunTotal(stepTotals: ReadonlyArray<{ objectApiName: string; recordCount: number }>): string {
        const totalRecordCount = stepTotals.reduce(function (total, stepTotal) { return total + stepTotal.recordCount; }, 0);
        return 'Generate records makes ' + totalRecordCount + ' ' + ( totalRecordCount === 1 ? 'record' : 'records' ) + ' in all: '
            + stepTotals.map(function (stepTotal) { return stepTotal.recordCount + ' ' + stepTotal.objectApiName; }).join(', ') + '.';
    }
}
// WHY A PREREQUISITE CANNOT BE GENERATED (#809): A FIELD ITS METADATA REQUIRES WOULD BE MISSING FROM ITS RECORDS, AND THE READER TICKS NO FIELD OF A PREREQUISITE
export class PrerequisiteRequiredFieldReason {
    static describeNoValue(objectApiName: string, fieldApiName: string): string {
        return objectApiName + '.' + fieldApiName + ' is required and its recipe has no faker value to generate from. Give it one on the Treecipe tab or in the recipe file, then load the records again.';
    }
    static describeLocked(objectApiName: string, fieldApiName: string, lockReason: string): string {
        return objectApiName + '.' + fieldApiName + ' is required and the Treecipe Adapter cannot fill it: ' + lockReason + '.';
    }
}
// WHAT Insert records SAYS OF A PREREQUISITE THE ORG REQUIRES MORE OF THAN ITS METADATA DOES: IT HAS NO BOXES TO TICK
export const RECIPE_COCKPIT_UPDATER_PREREQUISITE_REQUIRED_FIELD_ADVICE = 'Give it a faker value on the Treecipe tab or in the recipe file, load the records again and generate them again.';
export const RECIPE_COCKPIT_UPDATER_PREREQUISITES_GENERATE_LABEL = 'Generate prerequisites and records';
// WHERE A LOOKUP OF THE NEW RECORDS GETS ITS PARENTS (#822): THE PICKER'S HEADING AND EACH SOURCE'S LABEL, THE ONE COPY THE PANEL AND BOTH CONFIRMATIONS SAY
export const RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCES_HEADING = 'Parents';
export const RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCES_NOTE = 'Where each lookup of the new records gets its parent: the records the last load read, new records created first, or records you choose from the org.';
export const RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_LABELS = {
    loaded: 'Loaded records',
    createNew: 'Create new',
    chosen: 'Choose existing records',
    empty: 'Leave empty'
} as const;
export const RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_LABEL = 'Search';
export const RECIPE_COCKPIT_UPDATER_RECORD_SEARCHING_LABEL = 'Searching…';
export const RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_PLACEHOLDER = 'Name or Id';
export const RECIPE_COCKPIT_UPDATER_RECORD_CHOOSE_LABEL = 'Use ticked records';
export const RECIPE_COCKPIT_UPDATER_RECORD_CLEAR_LABEL = 'Clear';
export const RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_NOTE = 'Searches the org the records were loaded from, by name or by Id, at most 50 records. Several chosen records are used in turn, or a count per record for the lookup the records go under.';
// THE MOST CHARACTERS A SEARCH TAKES: A NAME FIELD HOLDS AT MOST 255, AND AN Id IS 18
export const RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH = 255;
// THE MOST RECORDS ONE LOOKUP TAKES: EACH IS SENT IN A SOQL Id LIST BEFORE THE INSERT
export const RECIPE_COCKPIT_UPDATER_CHOSEN_RECORD_LIMIT = 200;
export const RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_UNDER_TAG = 'the count is per record of it';
export const RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_REQUIRED_TAG = 'required';
// STEP 1'S "Or start from one record" (#822): ONE PARENT RECORD BY NAME OR Id, AND THE ONE OBJECT UNDER IT TO GENERATE NEW RECORDS OF
export const RECIPE_COCKPIT_UPDATER_QUICK_START_HEADING = 'Or start from one record';
export const RECIPE_COCKPIT_UPDATER_QUICK_START_NOTE = 'Search the parent object for one record, pick the object to make new records of, and Load and generate reads only that record and the objects on the way down to that object. No WHERE to type.';
export const RECIPE_COCKPIT_UPDATER_QUICK_START_SEARCH_BOX_NAME = 'Search the parent object for one record';
export const RECIPE_COCKPIT_UPDATER_QUICK_START_SEARCH_BUTTON_NAME = 'Search for one parent record';
export const RECIPE_COCKPIT_UPDATER_QUICK_START_OBJECT_LABEL = 'Generate records of';
export const RECIPE_COCKPIT_UPDATER_QUICK_START_LOAD_LABEL = 'Load and generate';
export const RECIPE_COCKPIT_UPDATER_QUICK_START_LOADING_LABEL = 'Loading…';
export const RECIPE_COCKPIT_UPDATER_QUICK_START_NO_RECORD_PICKED_REASON = 'Search for a record and pick one first.';
export const RECIPE_COCKPIT_UPDATER_QUICK_START_NO_OBJECT_REASON = 'The parent object has no object under it in this tree to make records of.';
export const RECIPE_COCKPIT_UPDATER_QUICK_START_OFF_PATH_REASON = 'Not loaded by this quick start: it read only the record picked and the objects on the way down to the object to generate. Load records reads them all.';
export class LookupSourceReason {
    static describeNoChosenRecords(objectApiName: string, fieldApiName: string, parentObjectApiName: string): string {
        return objectApiName + '.' + fieldApiName + ' is set to ' + RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_LABELS.chosen + ', and no ' + parentObjectApiName + ' record is chosen. Search for one and tick it, or pick another source.';
    }
    static describeLoadParentCreated(objectApiName: string, fieldApiName: string, parentObjectApiName: string): string {
        return objectApiName + '.' + fieldApiName + ' cannot ' + RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_LABELS.createNew.toLowerCase() + ': ' + parentObjectApiName + ' is the object step 1 loads by its WHERE, so a later load would not read new records of it. Choose existing ' + parentObjectApiName + ' records instead.';
    }
    // "Choose existing records: Standard Price Book, Acme Pricebook" -- AT MOST FIVE NAMES, THEN HOW MANY MORE
    // WHAT A LOOKUP SET TO Choose existing records SAYS UNDER ITS SOURCE: THE RECORDS CHOSEN, OR THAT NONE IS YET
    static describeChosenLine(parentObjectApiName: string, recordNames: readonly string[]): string {
        return recordNames.length === 0 ? 'No ' + parentObjectApiName + ' record chosen yet.' : 'Chosen: ' + this.describeChosenRecords(recordNames);
    }
    static describeMixedParentSources(parentObjectApiName: string, loadedLookupKey: string, createNewLookupKey: string): string {
        return loadedLookupKey + ' takes ' + RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_LABELS.loaded.toLowerCase() + ' of ' + parentObjectApiName + ' and ' + createNewLookupKey + ' is set to ' + RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_LABELS.createNew + ', and one run uses either the loaded ' + parentObjectApiName + ' records or new ones. Set both to the same source, or choose existing ' + parentObjectApiName + ' records for one of them.';
    }
    static describeNoSearchMatch(parentObjectApiName: string): string {
        return 'No ' + parentObjectApiName + ' record matches.';
    }
    static describeChosenRecords(recordNames: readonly string[]): string {
        const shownNames = recordNames.slice(0, 5).join(', ');
        return recordNames.length > 5 ? shownNames + ' and ' + String(recordNames.length - 5) + ' more' : shownNames;
    }
}
export const RECIPE_COCKPIT_UPDATER_PREREQUISITES_STALE_PREVIEW_REASON = 'The preview was made for other prerequisites than the ones listed now. Generate records again.';
export const RECIPE_COCKPIT_UPDATER_MARK_COLUMN_LABEL = 'Update';
export const RECIPE_COCKPIT_UPDATER_RESET_GLYPH = '↺';
// THE CELL SHOWS ONLY PART OF A LONG VALUE, OR ONE WITH LINE BREAKS, SO ITS EDITOR STARTS EMPTY AND SAYS WHAT SAVING DOES
export const RECIPE_COCKPIT_UPDATER_CUT_CELL_PLACEHOLDER = 'Replaces the whole value, which is longer than shown';
export const RECIPE_COCKPIT_UPDATER_LOCKED_GLYPH = '🔒';
export const RECIPE_COCKPIT_UPDATER_RESET_ALL_LABEL = 'Reset all';
export const RECIPE_COCKPIT_UPDATER_NO_ROW_MARKED_REASON = 'Mark a row first: the pencil at the start of a row marks it to update.';
export const RECIPE_COCKPIT_UPDATER_NO_CELL_CHANGED_REASON = 'Change a cell in a marked row first: its sample die makes a new value for it, its pencil takes one you type.';
export const RECIPE_COCKPIT_UPDATER_GENERATING_LABEL = 'Generating…';
export const RECIPE_COCKPIT_UPDATER_VALUE_EDIT_HINT = 'Keeps this value in the Treecipe Adapter only: nothing is written to the recipe or to the org.';

// "Test run" (#860): ONE RECORD OF THE OBJECT AND OF EACH OBJECT IT NEEDS FIRST, INSERTED TO LEARN WHETHER THE ORG TAKES THEM
export const RECIPE_COCKPIT_ADAPTER_TEST_RUN_LABEL = 'Test run';
export const RECIPE_COCKPIT_ADAPTER_TEST_RUN_RUNNING_LABEL = 'Testing…';
export const RECIPE_COCKPIT_ADAPTER_TEST_RUN_TITLE = 'Insert one record of this object, and one of each object under Created first, into the sandbox or scratch org selected, with the fields ticked. The count boxes and the generated records are left as they are.';
export const RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL = 'Delete test records';
export const RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETING_LABEL = 'Deleting…';
export const RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_TITLE = 'Delete the records the last test run inserted, children first. Their Ids are held by the Recipe Cockpit; no other record is touched.';
export const RECIPE_COCKPIT_ADAPTER_TEST_RUN_HELD_REASON = 'the records of the last test run are still in the org. Choose Delete test records first.';

// THE UPDATE (#418): THE GENERATED VALUES WRITTEN TO THE LOADED RECORDS BY Id, IN THE SANDBOX THEY WERE LOADED FROM
export const RECIPE_COCKPIT_UPDATER_UPDATE_LABEL = 'Update records';
export const RECIPE_COCKPIT_UPDATER_UPDATING_LABEL = 'Updating…';

// THE RESTORE (#419): A SNAPSHOT AN UPDATE SAVED, WRITTEN BACK TO ITS RECORDS BY Id, IN THE SANDBOX IT WAS TAKEN IN
export const RECIPE_COCKPIT_UPDATER_SNAPSHOTS_HEADING = 'Previous updates';
export const RECIPE_COCKPIT_UPDATER_NO_SNAPSHOTS_NOTE = 'No update of this tree has saved old values yet.';
export const RECIPE_COCKPIT_UPDATER_RESTORE_LABEL = 'Restore previous values…';
export const RECIPE_COCKPIT_UPDATER_RESTORING_LABEL = 'Restoring…';

// A PREVIEW ROW'S Id OPENS ITS RECORD (#556); THE HOST'S REFUSALS FOR IT STAY IN THE SERVICE
export const RECIPE_COCKPIT_RECORD_LINK_TITLE = 'Open this record in the org it was read from';

// HOW LONG A WHERE CLAUSE THE READER TYPES FOR ONE OBJECT MAY BE
export const RECIPE_COCKPIT_UPDATER_WHERE_MAX_LENGTH = 4000;

// "Faker?" (#734): WHAT A PICK DOES IN EACH OF THE ADAPTER'S EDITORS; THE LIST ITSELF SAYS WHAT THE TREECIPE TAB'S DOES
export const RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_FIELD_TITLE = 'Pick a faker function that fits this field’s type and name, with an example of each. It fills the pencil’s box; Save keeps it for the new records only.';
export const RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_CELL_TITLE = 'Pick a faker function that fits this column’s type and name, with an example of each. It fills the cell’s box; Save makes the cell’s new value from it.';
// A CELL'S FAKER FUNCTION (#808) IS SAVED AS THE ENTRY PICKED: AN EXPRESSION CHANGED BY HAND IS TYPED TEXT, WHICH THE HOST REFUSES FOR A CELL
export const RECIPE_COCKPIT_ADAPTER_CELL_EDITED_PICK_NOTE = 'A cell takes one value, not an expression: Save makes it from the function as picked. Pick it again, or type the value under Hard-coded value.';

/*
    "Create Treecipe from loaded records" (#803): the button under the load, why it is off, and what
    the Customize modal says when it opens from the load. The host's refusals stay in its own file.
*/
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_LABEL = 'Create Treecipe from loaded records';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_TITLE = 'Open Customize and create new recipe with the objects the load read no records of and the fields no loaded record fills already removed. Saving copies this tree\'s recipe with each kept object\'s count from the load; no value read from the org is written.';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_LOAD_REASON = 'Load records first: the new Treecipe is started from the records the last load read.';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_PARENT_RECORDS_REASON_PREFIX = 'The last load read no ';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_PARENT_RECORDS_REASON_SUFFIX = ' records: change the WHERE in step 1 and load again.';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_RECIPE_FILE_REASON = 'This tree has no recipe file of its own to copy.';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_BUSY_REASON = 'Records are being loaded, generated, updated or restored.';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_READING_NOTE = 'Reading the loaded records…';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_SOURCE_NOTE = 'Started from the records the Treecipe Adapter loaded: the objects it read no records of are removed, and Save gives each kept object its count from the load (records per parent record for a friend). No value read from the org is written.';
// "Started from a sample of 2000 loaded records: the load stopped at its cap."
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_SAMPLE_NOTE_PREFIX = 'Started from a sample of ';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_SAMPLE_NOTE_SUFFIX = ' loaded records: the load stopped at its cap.';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_EMPTY_FIELDS_NOTE_PREFIX = 'Fields no record loaded from ';
export const RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_EMPTY_FIELDS_NOTE_SUFFIX = ' fills start removed; fields the load did not read, locked and required fields and the lookups a kept object needs stay. ↺ restores any of them.';
