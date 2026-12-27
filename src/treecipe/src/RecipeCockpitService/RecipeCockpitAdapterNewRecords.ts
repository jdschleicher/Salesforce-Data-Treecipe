import * as vscode from 'vscode';
import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import {
    IAdaptedRecipeField,
    RecipeCockpitRecipeWriter
} from '../RecipeWriter/RecipeCockpitRecipeWriter';
import {
    LookupSourceReason,
    NewRecordsReason,
    RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT,
    RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_LABELS,
    RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCES_HEADING,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_PREVIEW_NOTE
} from './RecipeCockpitAdapterConstants';
import { RecipeCockpitAdapterRecordSearch } from './RecipeCockpitAdapterRecordSearch';
import { RecipeCockpitQuery } from './RecipeCockpitQuery';
import { RecipeCockpitRecordCreation } from './RecipeCockpitRecordCreation';
import {
    RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE,
    RECIPE_COCKPIT_UPDATER_TYPED_NICKNAME_REFUSAL
} from './RecipeCockpitAdapterEdits';
import {
    IRecipeCockpitHeldNewRecords,
    IRecipeCockpitHeldPrerequisiteLookup,
    IRecipeCockpitHeldPrerequisiteStep,
    RecipeCockpitAdapterState
} from './RecipeCockpitAdapterState';
import type { NewRecordLookupSource } from './RecipeCockpitNewRecordPrerequisites';
import type { IRecipeCockpitFoundRecord } from './RecipeCockpitAdapterRecordSearchQuery';
import { RecipeCockpitNewRecordPrerequisites } from './RecipeCockpitNewRecordPrerequisites';
import { RecipeCockpitPrerequisiteRequiredFields } from './RecipeCockpitPrerequisiteRequiredFields';
import { RecipeCockpitAdapterNewRecordsTag } from './RecipeCockpitAdapterNewRecordsTag';
// TYPES ONLY: THE HOST LOADS THIS FILE, NEVER THE OTHER WAY
import type {
    IRecipeCockpitHubForAdapterTab,
    IRecipeCockpitUpdaterLoadStateMessage,
    IRecipeCockpitUpdaterNewRecordsMessage,
    IRecipeCockpitUpdaterNewRecordsPageMessage,
    RecipeCockpitAdapterPanelAction
} from './RecipeCockpitAdapterHost';
import type {
    IRecipeCockpitUpdaterColumnPlan,
    RecipeCockpitUpdaterValueGenerator
} from './RecipeCockpitAdapterEdits';
import type { IRecipeCockpitPanelState } from './RecipeCockpitViewModel';
import type { IRecipeCockpitConfirmSection } from './RecipeCockpitConfirmContent';

/*
    "Generate new records" (#722, slice C of #719): new records of an object the tree already
    has, under the records a load read of the object above it. The reader ticks the fields, may
    type a fixed value or an expression for one, and sets a count per loaded parent record; the
    recipe's own backend then generates count x parents records, each given a loaded parent's Id.

    Everything is held on the HOST, one set per object, beside the loaded records it was made
    under and let go with them. Nothing is written to the org or to the recipe: slice D inserts.
    A field is generated from the column plan the load made for it (#721), so its lock, its
    expression and what a typed value is held to are the record table's own.
*/

export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL = 'Generate records';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOTE = RECIPE_COCKPIT_UPDATER_NEW_RECORDS_PREVIEW_NOTE;
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_FIXED_ONLY_REFUSAL = 'it takes a fixed value only, since this recipe\'s faker backend writes no expression for its type in the org.';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NO_EXPRESSION_REASON = 'its recipe has no faker expression for it. Type a value for it, or untick it.';

/*
    How a Test run (#860) uses the generate: one record of each object, under the first parent
    of each lookup. The test run asks its own confirmation with the fields planned here, and is
    handed the records, which are never held as the object's preview or posted.
*/
export interface IRecipeCockpitTestRecordsUse {
    confirm: (planned: { recordLines: string[]; warnings: string[]; sections: IRecipeCockpitConfirmSection[] }) => Promise<boolean>;
}

export type GenerateNewRecordsAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'generateUpdaterNewRecords' }>;
type NewRecordsPageAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'postUpdaterNewRecordsPage' }>;
type PlannedFieldSource = 'recipe' | 'recipeEdit' | 'recipeFixed' | 'orgExpression' | 'expression' | 'fixed';

interface IPlannedNewRecordField {
    fieldApiName: string;
    source: PlannedFieldSource;
    // WHAT THE CONFIRMATION SHOWS
    shownValue: string;
    // THE SCALAR A ONE-OBJECT RECIPE GENERATES FROM; ABSENT FOR A FIXED VALUE, WHICH NO BACKEND RUNS FOR
    valueText?: string;
    fixedValue?: unknown;
    // THE FIELD AS THE ADAPTED RECIPE WRITES IT ONCE THE RECORDS ARE INSERTED (#725)
    adaptedRecipeField: Omit<IAdaptedRecipeField, 'objectApiName' | 'fieldApiName'>;
}

// WHAT NEW RECORDS OF ONE OBJECT GO UNDER AND WHAT EACH FIELD IS HELD TO
export interface IRecipeCockpitNewRecordsTarget {
    parentObjectApiName: string;
    lookupFieldApiName: string;
    parentRecordIds: string[];
    columnPlans: IRecipeCockpitUpdaterColumnPlan[];
    // THE CHILD Add to data set PREPARED, WHICH THE RECIPE DOES NOT HAVE
    isOrgOnlyObject?: true;
}

const SOURCE_LABELS: Record<PlannedFieldSource, string> = {
    recipe: 'recipe expression',
    recipeEdit: 'expression edited on the Treecipe tab',
    recipeFixed: 'fixed value from the Treecipe tab',
    orgExpression: 'expression the recipe\'s backend writes for its type in the org',
    expression: 'expression typed here',
    fixed: 'fixed value typed here'
};

// A FIELD'S LINE IN A CONFIRMATION: WHERE ITS VALUE COMES FROM, AND THE VALUE
const describePlannedField = (plannedField: IPlannedNewRecordField): string => `  ${plannedField.fieldApiName} -- ${SOURCE_LABELS[plannedField.source]}: ${plannedField.shownValue}`;

export class RecipeCockpitAdapterNewRecords {

    /*
        The loaded Ids of the object new records of objectApiName go under by lookupFieldApiName (the
        first lookup it has when none is named), in load order: the ones the records are spread
        under. Undefined when the load did not read that object, empty when it read none of it.
    */
    static listParentRecordIds(objectApiName: string, lookupFieldApiName?: string): string[] | undefined {
        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const parentLookup = this.findParentLookup(objectApiName, lookupFieldApiName);
        const parentRecords = parentLookup ? heldRecords?.recordsByObjectApiName.get(parentLookup.parentObjectApiName) : undefined;
        return parentRecords?.flatMap(parentRecord => {
            const parentRecordId = RecipeCockpitQuery.readLinkedRecordId(parentRecord, 'Id');
            return parentRecordId === undefined ? [] : [parentRecordId];
        });
    }

    // ONE OF THE OBJECT'S LOOKUPS TO AN OBJECT OF THE LOAD (#735), BY NAME, OR THE FIRST WHEN NONE IS NAMED
    private static findParentLookup(objectApiName: string, lookupFieldApiName?: string): { fieldApiName: string; parentObjectApiName: string } | undefined {
        const parentLookups = RecipeCockpitAdapterState.heldUpdaterRecords?.newRecordsTargetsByObjectApiName.get(objectApiName)?.parentLookups ?? [];
        return lookupFieldApiName === undefined ? parentLookups[0] : parentLookups.find(parentLookup => parentLookup.fieldApiName === lookupFieldApiName);
    }

    /*
        What new records of an object go under and are generated from, or undefined when none can
        be: a TREE object below the parent, whether or not the load read any of it (#735: the chosen
        lookup to an object of the load, that object's loaded records and the column plans made from
        the recipe), or the ORG-ONLY child Add to data set prepared for this card and this load (#447:
        its lookup, the parents it was prepared under, and its retrieved fields as plans). One answer
        for the router and the run.
    */
    static resolveTarget(objectApiName: string, treeKey: string, lookupFieldApiName?: string): IRecipeCockpitNewRecordsTarget | undefined {

        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        if ( !heldRecords ) {
            return undefined;
        }

        const newRecordsTarget = heldRecords.newRecordsTargetsByObjectApiName.get(objectApiName);
        if ( newRecordsTarget ) {
            const parentLookup = this.findParentLookup(objectApiName, lookupFieldApiName);
            return parentLookup
                ? { parentObjectApiName: parentLookup.parentObjectApiName, lookupFieldApiName: parentLookup.fieldApiName, parentRecordIds: this.listParentRecordIds(objectApiName, parentLookup.fieldApiName) ?? [], columnPlans: newRecordsTarget.columnPlans }
                : undefined;
        }

        const heldChild = RecipeCockpitAdapterState.heldAdapterChild;
        if ( !heldChild || heldChild.resultKey !== heldRecords.resultKey || heldChild.treeKey !== treeKey || heldChild.childObjectApiName !== objectApiName
                || ( lookupFieldApiName !== undefined && lookupFieldApiName !== heldChild.lookupFieldApiName ) ) {
            return undefined;
        }

        // A WHOLE-STRING NICKNAME IS A REFERENCE TO faker-js AND THE INSERT'S Id SWAP, NEVER TEXT: THE CHILD'S BLOCK HAS ONE OF ITS OWN
        const recipeNicknames = [`${objectApiName}_Adapter_NickName`];
        return {
            parentObjectApiName: heldChild.parentObjectApiName,
            lookupFieldApiName: heldChild.lookupFieldApiName,
            parentRecordIds: heldChild.parentRecordIds,
            isOrgOnlyObject: true,
            columnPlans: [...heldChild.fields.values()].map((offeredField): IRecipeCockpitUpdaterColumnPlan => offeredField.lockReason !== undefined
                ? { fieldApiName: offeredField.fieldViewModel.fieldApiName, lockReason: offeredField.lockReason }
                : {
                    fieldApiName: offeredField.fieldViewModel.fieldApiName,
                    typing: { fieldViewModel: offeredField.fieldViewModel, declaredPicklistValues: offeredField.picklistValues.length > 0 ? offeredField.picklistValues : undefined, recipeNicknames: recipeNicknames, isOrgOnly: true },
                    ...( offeredField.expression !== undefined
                        ? { generation: { source: 'orgExpression' as const, valueText: RecipeCockpitRecipeWriter.toFixedValueScalar({ value: offeredField.expression, kind: 'expression' }), isOrgOnly: true as const } }
                        : {} )
                })
        };

    }

    static async generateFromPanel(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                   panelState: IRecipeCockpitPanelState,
                                   generateAction: GenerateNewRecordsAction,
                                   generateValues: RecipeCockpitUpdaterValueGenerator) {

        const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: generateAction.treeKey, runKind: 'generateNew', objectApiName: generateAction.objectApiName };

        if ( RecipeCockpitAdapterState.isUpdaterLoadInFlight ) {
            hub.postToPanel(cockpitPanel, RecipeCockpitAdapterState.updaterLoadRunStateMessage ?? notRunning);
            return;
        }

        RecipeCockpitAdapterState.isUpdaterLoadInFlight = true;
        RecipeCockpitAdapterState.setUpdaterLoadState(hub, { ...notRunning, isRunning: true });

        try {
            await this.performGenerate(hub, cockpitPanel, panelState, generateAction, generateValues);
        } finally {
            RecipeCockpitAdapterState.isUpdaterLoadInFlight = false;
            RecipeCockpitAdapterState.setUpdaterLoadState(hub, notRunning);
        }

    }

    // ONE TEST RECORD OF THE OBJECT AND OF EACH OBJECT IT NEEDS FIRST (#860), PLANNED AND GENERATED AS Generate records DOES; UNDEFINED WHEN REFUSED, DECLINED OR CANCELLED
    static async generateTestRecords(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                     panelState: IRecipeCockpitPanelState,
                                     generateAction: GenerateNewRecordsAction,
                                     generateValues: RecipeCockpitUpdaterValueGenerator,
                                     testRecordsUse: IRecipeCockpitTestRecordsUse): Promise<IRecipeCockpitHeldNewRecords | undefined> {
        return this.performGenerate(hub, cockpitPanel, panelState, generateAction, generateValues, testRecordsUse);
    }

    private static async performGenerate(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                         panelState: IRecipeCockpitPanelState,
                                         generateAction: GenerateNewRecordsAction,
                                         generateValues: RecipeCockpitUpdaterValueGenerator,
                                         testRecordsUse?: IRecipeCockpitTestRecordsUse): Promise<IRecipeCockpitHeldNewRecords | undefined> {

        const { treeKey, renderSequence, objectApiName, lookupFieldApiName: chosenLookupFieldApiName, countPerParent, fieldRequests } = generateAction;
        const clickedRecipeDataMessage = panelState.recipeDataMessage;
        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const target = this.resolveTarget(objectApiName, treeKey, chosenLookupFieldApiName);
        const refuse = (reason: string) => VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`${this.describeNothingGenerated(objectApiName, testRecordsUse)}: ${reason}`));

        if ( !clickedRecipeDataMessage || clickedRecipeDataMessage.renderSequence !== renderSequence || !heldRecords || heldRecords.renderSequence !== renderSequence || !target ) {
            return;
        }

        const { columnPlans, parentObjectApiName, lookupFieldApiName } = target;
        const parentRecordIds = testRecordsUse ? target.parentRecordIds.slice(0, 1) : target.parentRecordIds;

        const fakerService = hub.readTreeFakerService(panelState, treeKey);
        if ( !fakerService ) {
            refuse('this card has no single recipe file whose faker backend can be told.');
            return;
        }

        const plannedFields: IPlannedNewRecordField[] = [];

        for ( const fieldRequest of fieldRequests ) {

            const fieldLabel = `${objectApiName}.${fieldRequest.fieldApiName}`;
            const columnPlan = columnPlans.find(candidatePlan => candidatePlan.fieldApiName === fieldRequest.fieldApiName);

            if ( !columnPlan || columnPlan.lockReason !== undefined || !columnPlan.typing ) {
                refuse(`${fieldLabel} cannot be filled${columnPlan?.lockReason ? `: ${columnPlan.lockReason}` : ''}.`);
                return;
            }

            if ( fieldRequest.value === undefined ) {
                const plannedField = this.planFieldFromItsPlan(columnPlan);
                if ( !plannedField ) {
                    refuse(`${fieldLabel}: ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NO_EXPRESSION_REASON}`);
                    return;
                }
                plannedFields.push(plannedField);
                continue;
            }

            const valueRefusal = columnPlan.typing.recipeNicknames.includes(fieldRequest.value)
                ? `"${fieldRequest.value}" ${RECIPE_COCKPIT_UPDATER_TYPED_NICKNAME_REFUSAL}`
                : hub.validateFixedValueInput(fieldRequest.value, columnPlan.typing.fieldViewModel, columnPlan.typing.declaredPicklistValues);
            if ( valueRefusal !== undefined ) {
                refuse(`${fieldLabel}: ${valueRefusal}`);
                return;
            }

            const valueKind = hub.resolveFixedValueKind(fieldRequest.value, columnPlan.typing.fieldViewModel);
            // AS Add to data set REFUSES IT (#447): A TYPE THE BACKEND WRITES NO EXPRESSION FOR IN THE ORG TAKES A FIXED VALUE ONLY
            if ( valueKind === 'expression' && columnPlan.typing.isOrgOnly && !columnPlan.generation ) {
                refuse(`${fieldLabel}: ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_FIXED_ONLY_REFUSAL}`);
                return;
            }
            const typedScalar = RecipeCockpitRecipeWriter.toFixedValueScalar({ value: fieldRequest.value, kind: valueKind });
            const typedRecipeField = { valueText: typedScalar, ...( columnPlan.typing.isOrgOnly ? { isOrgOnly: true as const } : {} ) };
            plannedFields.push(valueKind === 'expression'
                ? { fieldApiName: columnPlan.fieldApiName, source: 'expression', shownValue: fieldRequest.value, valueText: typedScalar, adaptedRecipeField: typedRecipeField }
                : { fieldApiName: columnPlan.fieldApiName, source: 'fixed', shownValue: fieldRequest.value, fixedValue: RecipeCockpitAdapterState.toUpdaterFixedValue(fieldRequest.value, valueKind), adaptedRecipeField: typedRecipeField });

        }

        if ( generateAction.prerequisiteCounts ) {
            return this.performGenerateWithPrerequisites(hub, cockpitPanel, panelState, generateAction, generateValues, fakerService, plannedFields, testRecordsUse);
        }

        const parentRecordIdsByRecord = RecipeCockpitRecordCreation.spreadParentIds(parentRecordIds, countPerParent);
        if ( !parentRecordIdsByRecord ) {
            refuse(NewRecordsReason.describeNoParents(objectApiName, parentObjectApiName));
            return;
        }

        const recordCount = parentRecordIdsByRecord.length;
        const describeRecords = (count: number, describedObjectApiName: string) => `${count} ${describedObjectApiName} ${count === 1 ? 'record' : 'records'}`;
        const parentNameTag = generateAction.isTaggedWithParentName ? RecipeCockpitAdapterNewRecordsTag.planParentNameTag(heldRecords, [{ objectApiName: objectApiName, columnPlans: columnPlans }]) : undefined;
        plannedFields.push(...RecipeCockpitAdapterNewRecordsTag.planTaggedNameField(plannedFields, objectApiName, parentNameTag, columnPlan => this.planFieldFromItsPlan(columnPlan)));
        const fieldLines = RecipeCockpitAdapterNewRecordsTag.describeFieldLines(plannedFields, describePlannedField, parentNameTag?.plansByObjectApiName.get(objectApiName), parentNameTag?.rootObjectApiName);
        const expressionWarnings = plannedFields
            .filter(plannedField => plannedField.source === 'expression')
            .map(plannedField => `Runs the expression typed for ${objectApiName}.${plannedField.fieldApiName}: ${plannedField.shownValue}`);
        const fieldSections = [
            {
                title: testRecordsUse ? `Fields of ${objectApiName}` : 'Fields',
                count: fieldLines.length + 1,
                lines: [
                    `  ${lookupFieldApiName} -- the Id of a loaded ${parentObjectApiName} record${testRecordsUse ? '' : `, ${countPerParent} in a row`}`,
                    ...fieldLines
                ]
            },
            ...( parentNameTag ? [parentNameTag.section] : [] )
        ];
        const isConfirmed = testRecordsUse
            ? await testRecordsUse.confirm({ recordLines: [`${describeRecords(recordCount, objectApiName)}, under a loaded ${parentObjectApiName} record`], warnings: expressionWarnings, sections: fieldSections })
            : await hub.confirmInPanel(
                `Generate ${describeRecords(recordCount, `new ${objectApiName}`)} under the loaded ${parentObjectApiName} records?`,
                {
                    summary: [
                        `${countPerParent} per ${parentObjectApiName} record, under ${describeRecords(parentRecordIds.length, parentObjectApiName)}: ${describeRecords(recordCount, objectApiName)}`,
                        '',
                        `Generated by the recipe's own backend, ${fakerService}. ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOTE}`
                    ],
                    // AN EXPRESSION TYPED HERE IS CODE THE BACKEND RUNS, SO IT STAYS ON SCREEN RATHER THAN FOLDED IN THE FIELDS SECTION
                    warnings: expressionWarnings,
                    sections: fieldSections
                },
                RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL
            ) === RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL;

        const isStillCurrent = () => hub.recipeCockpitPanel === cockpitPanel
                                    && hub.recipeCockpitPanelState === panelState
                                    && panelState.recipeDataMessage === clickedRecipeDataMessage
                                    && RecipeCockpitAdapterState.heldUpdaterRecords === heldRecords;

        if ( !isConfirmed || !isStillCurrent() ) {
            return;
        }

        const generatedFields = plannedFields.flatMap(plannedField => plannedField.valueText === undefined ? [] : [{ fieldApiName: plannedField.fieldApiName, valueText: plannedField.valueText }]);
        // EVERY FIELD FIXED: THERE IS NOTHING FOR A BACKEND TO GENERATE, SO NONE RUNS
        let generation: Awaited<ReturnType<RecipeCockpitUpdaterValueGenerator>> = generatedFields.length === 0
            ? { records: Array.from({ length: recordCount }, () => ({ attributes: { type: objectApiName } })) }
            : { isCancelled: true };

        if ( generatedFields.length > 0 ) {
            await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: RecipeYamlScalar.escapeForNotification(`Recipe Cockpit: generating ${describeRecords(recordCount, `new ${objectApiName}`)} with ${fakerService}`),
                cancellable: true
            }, async (progress, cancellationToken) => {
                generation = await generateValues(fakerService, objectApiName, recordCount, generatedFields, () => cancellationToken.isCancellationRequested,
                                                  (generatedCount: number) => progress.report({ message: `${generatedCount} of ${recordCount}` }));
            });
        }

        const finishedGeneration = generation as Awaited<ReturnType<RecipeCockpitUpdaterValueGenerator>>;

        if ( 'refusal' in finishedGeneration ) {
            refuse(finishedGeneration.refusal);
            return;
        }
        if ( 'isCancelled' in finishedGeneration ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(testRecordsUse ? `${this.describeNothingGenerated(objectApiName, testRecordsUse)}: generating it was cancelled.` : `Generating the new ${objectApiName} records was cancelled, so none were kept.`));
            return;
        }
        if ( !isStillCurrent() ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`The new ${objectApiName} records were not kept: the run on screen or its records changed while they were generated. Generate them again.`));
            return;
        }
        // A RUN THAT ANSWERED ANOTHER NUMBER OF RECORDS WOULD LEAVE A PARENT WITH TOO FEW OR A RECORD WITH NO PARENT
        if ( finishedGeneration.records.length !== recordCount ) {
            refuse(`${fakerService} generated ${finishedGeneration.records.length} records where ${recordCount} were asked for.`);
            return;
        }

        // EACH CHUNK OF A RUN NUMBERS ITS referenceIds FROM 1, SO EVERY RECORD IS GIVEN ONE BY ITS PLACE IN THE WHOLE SET, OR AN INSERT WOULD READ TWO RECORDS AS ONE
        const records = finishedGeneration.records;
        records.forEach((record, recordIndex) => {
            const attributes = record.attributes && typeof record.attributes === 'object' ? record.attributes as Record<string, unknown> : {};
            record.attributes = { ...attributes, referenceId: `${objectApiName}_Adapter_Reference_${recordIndex + 1}` };
            record[lookupFieldApiName] = parentRecordIdsByRecord[recordIndex];
            plannedFields.forEach(plannedField => {
                // A BACKEND THAT WROTE NO VALUE FOR A FIELD (A null EXPRESSION) GIVES IT NONE, NEVER ANOTHER RECORD'S
                record[plannedField.fieldApiName] = plannedField.valueText === undefined ? plannedField.fixedValue : record[plannedField.fieldApiName] ?? null;
            });
        });
        if ( parentNameTag ) {
            RecipeCockpitAdapterNewRecordsTag.applyParentNameTag(records, parentRecordIdsByRecord.map(parentRecordId => parentNameTag.topParentNamesByRecordId.get(parentRecordId)), parentNameTag.plansByObjectApiName.get(objectApiName));
        }

        const generatedNewRecords: IRecipeCockpitHeldNewRecords = {
            parentObjectApiName: parentObjectApiName,
            lookupFieldApiName: lookupFieldApiName,
            countPerParent: countPerParent,
            columnFieldApiNames: [lookupFieldApiName, ...RecipeCockpitAdapterNewRecordsTag.listFilledFieldApiNames(plannedFields, parentNameTag?.plansByObjectApiName.get(objectApiName), records)],
            records: records,
            adaptedRecipeFields: plannedFields.map(plannedField => ({ objectApiName: objectApiName, fieldApiName: plannedField.fieldApiName, ...plannedField.adaptedRecipeField })),
            isOrgOnlyObject: target.isOrgOnlyObject === true
        };
        // A TEST RUN INSERTS THEM AS A CHAIN OF ONE OBJECT, WHOSE ONE LOOKUP IS TO A LOADED RECORD
        if ( testRecordsUse ) {
            return { ...generatedNewRecords, prerequisiteRun: { steps: [], objectLookups: [{ fieldApiName: lookupFieldApiName, parentObjectApiName: parentObjectApiName, isNewParent: false }] } };
        }

        if ( RecipeCockpitAdapterState.heldUpdaterNewRecords?.resultKey !== heldRecords.resultKey ) {
            RecipeCockpitAdapterState.heldUpdaterNewRecords = { resultKey: heldRecords.resultKey, byObjectApiName: new Map() };
        }
        RecipeCockpitAdapterState.heldUpdaterNewRecords.byObjectApiName.set(objectApiName, generatedNewRecords);

        const firstPage = this.buildPage(objectApiName, 0);
        if ( !firstPage ) {
            return;
        }

        const newRecordsMessage: IRecipeCockpitUpdaterNewRecordsMessage = {
            command: 'updaterNewRecords',
            renderSequence: renderSequence,
            treeKey: treeKey,
            objectApiName: objectApiName,
            parentObjectApiName: parentObjectApiName,
            lookupFieldApiName: lookupFieldApiName,
            countPerParent: countPerParent,
            recordCount: records.length,
            pageCount: Math.ceil(records.length / RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE),
            columns: firstPage.columns,
            rows: firstPage.rows
        };
        panelState.updaterNewRecordsMessages = [...( panelState.updaterNewRecordsMessages ?? [] ).filter(heldMessage => heldMessage.objectApiName !== objectApiName), newRecordsMessage];
        hub.postToPanel(cockpitPanel, newRecordsMessage);

        VSCodeWorkspaceService.showInformationMessage(RecipeYamlScalar.escapeForNotification(
            `Generated ${describeRecords(records.length, `new ${objectApiName}`)}, ${countPerParent} per loaded ${parentObjectApiName} record. Nothing was written to the org.`));

    }

    private static describeNothingGenerated(objectApiName: string, testRecordsUse: IRecipeCockpitTestRecordsUse | undefined): string {
        return testRecordsUse ? `No ${objectApiName} test record was inserted` : `No new ${objectApiName} records were generated`;
    }

    // A FIELD FILLED FROM WHAT THE LOAD PLANNED FOR ITS COLUMN: THE TREECIPE TAB'S FIXED VALUE OR EDIT FIRST, THEN THE RECIPE'S EXPRESSION. UNDEFINED WHEN THE PLAN HAS NOTHING TO GENERATE FROM
    private static planFieldFromItsPlan(columnPlan: IRecipeCockpitUpdaterColumnPlan): IPlannedNewRecordField | undefined {

        const generation = columnPlan.generation;
        if ( !generation || !columnPlan.typing || columnPlan.lockReason !== undefined ) {
            return undefined;
        }

        // AS AN UPDATE RECORDS IT (#448): THE RECIPE'S OWN VALUE KEEPS ITS LINES, AN ORG-ONLY FIELD IS ADDED TO THE BLOCK
        const adaptedRecipeField = {
            valueText: generation.recipeValueText ?? generation.valueText,
            ...( generation.source === 'orgExpression' ? {} : { isRecipeValue: true as const } ),
            ...( columnPlan.typing.isOrgOnly ? { isOrgOnly: true as const } : {} )
        };

        return generation.source === 'recipeFixed'
            ? { fieldApiName: columnPlan.fieldApiName, source: 'recipeFixed', shownValue: generation.valueText, fixedValue: generation.fixedValue, adaptedRecipeField: adaptedRecipeField }
            : { fieldApiName: columnPlan.fieldApiName, source: generation.source, shownValue: this.readScalarText(generation.valueText), valueText: generation.valueText, adaptedRecipeField: adaptedRecipeField };

    }

    /*
        Generate records for an object that needs parents the load does not have (#751): each
        prerequisite's new records first, parents before children, then the object's own, in one
        confirmation and one run. A prerequisite is filled with every field the load planned a
        value for -- the fields its own Generate new records view starts ticked -- and with every
        field it requires (#809); the object asked about with the fields the reader ticked. Every lookup the chain needs is set: to a loaded
        record's Id, or to the referenceId of a new record generated earlier in this run, which the
        insert swaps for the Id the org gives it. Held with the object, and let go with it.
    */
    private static async performGenerateWithPrerequisites(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                                          panelState: IRecipeCockpitPanelState,
                                                          generateAction: GenerateNewRecordsAction,
                                                          generateValues: RecipeCockpitUpdaterValueGenerator,
                                                          fakerService: Parameters<RecipeCockpitUpdaterValueGenerator>[0],
                                                          objectPlannedFields: IPlannedNewRecordField[],
                                                          testRecordsUse?: IRecipeCockpitTestRecordsUse): Promise<IRecipeCockpitHeldNewRecords | undefined> {

        const { treeKey, renderSequence, objectApiName, countPerParent } = generateAction;
        const clickedRecipeDataMessage = panelState.recipeDataMessage;
        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const refuse = (reason: string) => VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`${this.describeNothingGenerated(objectApiName, testRecordsUse)}: ${reason}`));

        if ( !clickedRecipeDataMessage || !heldRecords || !generateAction.prerequisiteCounts ) {
            return;
        }

        // THE RECORDS CHOSEN FOR EACH LOOKUP (#822) AS THEY ARE NOW: THE ONES THE ROUTER COUNTED, UNLESS A PICK CHANGED SINCE, WHICH THE CHECKS BELOW CATCH
        const chosenRecordsByFieldApiName = RecipeCockpitAdapterRecordSearch.listChosenRecords(objectApiName);
        const chosenRecordCounts = RecipeCockpitAdapterRecordSearch.countChosenRecords(objectApiName);
        const prerequisiteGraph = heldRecords.prerequisiteGraph;
        // EACH OBJECT TO CREATE FIRST GOES UNDER THE PARENTS ITS OWN STEP CHOSE (#838), PLANNED AGAIN HERE BY THE RULE THE ROUTER RAN
        const chain = RecipeCockpitNewRecordPrerequisites.findChain({ ...prerequisiteGraph, objectApiName: objectApiName, chosenLookupFieldApiName: generateAction.lookupFieldApiName, tickedOptionalLookupKeys: generateAction.tickedOptionalLookupKeys,
            ...( generateAction.lookupSources ? { lookupSources: generateAction.lookupSources, chosenRecordCounts: chosenRecordCounts } : {} ),
            ...( generateAction.stepChoices ? { stepChoices: RecipeCockpitAdapterRecordSearch.withChosenRecordCounts(generateAction.stepChoices) } : {} ) });
        const steps = chain && !chain.blocker ? RecipeCockpitNewRecordPrerequisites.listSteps(objectApiName, chain) : [];
        const plannedStepCounts = RecipeCockpitNewRecordPrerequisites.planRecordCounts(steps, prerequisiteGraph.objects,
            new Map([...generateAction.prerequisiteCounts.map(prerequisiteCount => [prerequisiteCount.objectApiName, prerequisiteCount.countPerParent] as const), [objectApiName, countPerParent]]), chosenRecordCounts);
        // A TEST RUN MAKES ONE RECORD OF EACH OBJECT, HOWEVER MANY PARENTS A LOOKUP HAS
        const stepCounts = testRecordsUse ? plannedStepCounts?.map(stepCount => ({ ...stepCount, recordCount: 1 })) : plannedStepCounts;

        if ( !chain || chain.blocker || !RecipeCockpitNewRecordPrerequisites.isChainRun(chain) || !stepCounts || chain.underLookupFieldApiName === undefined
                || chain.prerequisites.length !== generateAction.prerequisiteCounts.length
                // RECORDS CHOSEN SINCE THE ROUTER COUNTED MULTIPLY A STEP'S RECORDS (#838): THE RUN HOLDS ITS TOTAL TO THE LIMIT AGAIN
                || stepCounts.reduce((total, stepCount) => total + stepCount.recordCount, 0) > RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT
                || ( generateAction.stepChoices && !RecipeCockpitNewRecordPrerequisites.isEveryStepChoiceOffered(chain.prerequisites, generateAction.stepChoices) ) ) {
            refuse('the objects to create first, or the records chosen for a lookup, are no longer the ones counted. Generate the records again.');
            return;
        }

        const describeRecords = (count: number, describedObjectApiName: string) => `${count} ${describedObjectApiName} ${count === 1 ? 'record' : 'records'}`;
        const describeCount = (stepCount: typeof stepCounts[number]) => stepCount.primaryParentObjectApiName === undefined
            ? `${stepCount.countPerParent} in all`
            : `${stepCount.countPerParent} per ${stepCount.primaryParentObjectApiName} record`;
        const prerequisiteObjectApiNames = new Set(chain.prerequisites.map(prerequisite => prerequisite.objectApiName));
        const parentNameTag = generateAction.isTaggedWithParentName
            ? RecipeCockpitAdapterNewRecordsTag.planParentNameTag(heldRecords, steps.map(step => ({ objectApiName: step.objectApiName, columnPlans: heldRecords.newRecordsTargetsByObjectApiName.get(step.objectApiName)?.columnPlans ?? [] })))
            : undefined;

        const plannedSteps = steps.map((step, stepIndex) => {
            const columnPlans = heldRecords.newRecordsTargetsByObjectApiName.get(step.objectApiName)?.columnPlans ?? heldRecords.prerequisiteColumnPlansByObjectApiName.get(step.objectApiName) ?? [];
            const primaryLookup = step.lookups.find(wiredLookup => wiredLookup.fieldApiName === step.primaryLookupFieldApiName);
            const requiredColumnPlans = RecipeCockpitPrerequisiteRequiredFields.listStepRequiredPlans(
                heldRecords.requiredColumnPlansByObjectApiName.get(step.objectApiName) ?? [], columnPlans, step.lookups.map(wiredLookup => wiredLookup.fieldApiName));
            const untaggedPlannedFields = step.objectApiName === objectApiName
                ? objectPlannedFields
                : RecipeCockpitPrerequisiteRequiredFields.listFilledPlans(columnPlans, requiredColumnPlans).flatMap(columnPlan => this.planFieldFromItsPlan(columnPlan) ?? []);
            const plannedFields = [...untaggedPlannedFields, ...RecipeCockpitAdapterNewRecordsTag.planTaggedNameField(untaggedPlannedFields, step.objectApiName, parentNameTag, columnPlan => this.planFieldFromItsPlan(columnPlan))];
            return {
                step: step,
                unfilledRequiredFieldReason: step.objectApiName === objectApiName
                    ? undefined
                    : RecipeCockpitPrerequisiteRequiredFields.findUnfilledReason(step.objectApiName, requiredColumnPlans, plannedFields.map(plannedField => plannedField.fieldApiName)),
                stepCount: stepCounts[stepIndex],
                // THE LOOKUP THE COUNT IS PER RECORD OF FIRST, AS THE PREVIEW'S COLUMNS RUN; A CHOSEN ONE (#822) HOLDS ITS RECORDS, NEVER A NEW PARENT
                lookups: [...( primaryLookup ? [primaryLookup] : [] ), ...step.lookups.filter(wiredLookup => wiredLookup !== primaryLookup)]
                    .map((wiredLookup): IRecipeCockpitHeldPrerequisiteLookup => ({
                        fieldApiName: wiredLookup.fieldApiName,
                        parentObjectApiName: wiredLookup.parentObjectApiName,
                        isNewParent: wiredLookup.isChosen !== true && prerequisiteObjectApiNames.has(wiredLookup.parentObjectApiName),
                        ...( wiredLookup.isChosen ? { chosenParents: RecipeCockpitAdapterRecordSearch.listChosenRecords(step.objectApiName).get(wiredLookup.fieldApiName) ?? [] } : {} )
                    })),
                plannedFields: plannedFields
            };
        });

        const unfilledRequiredFieldReason = plannedSteps.find(plannedStep => plannedStep.unfilledRequiredFieldReason !== undefined)?.unfilledRequiredFieldReason;
        if ( unfilledRequiredFieldReason !== undefined ) {
            refuse(unfilledRequiredFieldReason);
            return;
        }
        const totalRecordCount = stepCounts.reduce((total, stepCount) => total + stepCount.recordCount, 0);

        // AN EXPRESSION TYPED HERE IS CODE THE BACKEND RUNS, SO IT STAYS ON SCREEN RATHER THAN FOLDED IN THE FIELDS SECTION
        const expressionWarnings = objectPlannedFields
            .filter(plannedField => plannedField.source === 'expression')
            .map(plannedField => `Runs the expression typed for ${objectApiName}.${plannedField.fieldApiName}: ${plannedField.shownValue}`);
        const fieldSections = [
            ...plannedSteps.map(plannedStep => {
                const fieldLines = RecipeCockpitAdapterNewRecordsTag.describeFieldLines(plannedStep.plannedFields, describePlannedField, parentNameTag?.plansByObjectApiName.get(plannedStep.step.objectApiName), parentNameTag?.rootObjectApiName);
                return {
                    title: `Fields of ${plannedStep.step.objectApiName}`,
                    count: plannedStep.lookups.length + fieldLines.length,
                    lines: [
                        ...plannedStep.lookups.map(wiredLookup => `  ${wiredLookup.fieldApiName} -- ${this.describeHeldLookup(wiredLookup)}`),
                        ...fieldLines
                    ]
                };
            }),
            ...chain.prerequisites.flatMap(prerequisite => prerequisite.lookupOffers
                ? [this.buildLookupSourcesSection(prerequisite.objectApiName, prerequisite.lookupOffers, RecipeCockpitAdapterRecordSearch.listChosenRecords(prerequisite.objectApiName))]
                : []),
            this.buildLookupSourcesSection(objectApiName, chain.lookupOffers ?? chain.objectLookups.map(objectLookup => ({ fieldApiName: objectLookup.fieldApiName, parentObjectApiName: objectLookup.parentObjectApiName, source: objectLookup.isChosen ? 'chosen' as const : 'loaded' as const })), chosenRecordsByFieldApiName),
            ...( parentNameTag ? [parentNameTag.section] : [] )
        ];
        const recordLines = plannedSteps.map(plannedStep => RecipeCockpitNewRecordPrerequisites.describeStepTotal(plannedStep.step, plannedStep.stepCount, prerequisiteObjectApiNames));
        const isConfirmed = testRecordsUse
            ? await testRecordsUse.confirm({ recordLines: plannedSteps.map(plannedStep => describeRecords(1, plannedStep.step.objectApiName)), warnings: expressionWarnings, sections: fieldSections })
            : await hub.confirmInPanel(
                steps.length === 1
                    ? `Generate ${describeRecords(totalRecordCount, `new ${objectApiName}`)}?`
                    : `Generate ${describeRecords(totalRecordCount, 'new')} of ${steps.length} objects: ${objectApiName} and the records it needs first?`,
                {
                    summary: [
                        ...recordLines,
                        '',
                        `${steps.length === 1 ? '' : 'Created in this order, parents first. '}Generated by the recipe's own backend, ${fakerService}. ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOTE}`
                    ],
                    warnings: expressionWarnings,
                    sections: fieldSections
                },
                RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL
            ) === RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL;

        const isStillCurrent = () => hub.recipeCockpitPanel === cockpitPanel
                                    && hub.recipeCockpitPanelState === panelState
                                    && panelState.recipeDataMessage === clickedRecipeDataMessage
                                    && RecipeCockpitAdapterState.heldUpdaterRecords === heldRecords;

        if ( !isConfirmed || !isStillCurrent() ) {
            return;
        }

        // EACH STEP'S RECORDS AS ITS BACKEND RUN ANSWERED THEM, OR WHY THE WHOLE RUN KEEPS NONE
        const generatedRecordsByStep: Record<string, unknown>[][] = [];
        let stopText: string | undefined;

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: RecipeYamlScalar.escapeForNotification(`Recipe Cockpit: generating ${describeRecords(totalRecordCount, 'new')} of ${steps.length} objects with ${fakerService}`),
            cancellable: true
        }, async (progress, cancellationToken) => {

            for ( const plannedStep of plannedSteps ) {

                const stepObjectApiName = plannedStep.step.objectApiName;
                const recordCount = plannedStep.stepCount.recordCount;
                const generatedFields = plannedStep.plannedFields.flatMap(plannedField => plannedField.valueText === undefined ? [] : [{ fieldApiName: plannedField.fieldApiName, valueText: plannedField.valueText }]);
                // EVERY FIELD FIXED: THERE IS NOTHING FOR A BACKEND TO GENERATE, SO NONE RUNS
                const generation = generatedFields.length === 0
                    ? { records: Array.from({ length: recordCount }, (): Record<string, unknown> => ({ attributes: { type: stepObjectApiName } })) }
                    : await generateValues(fakerService, stepObjectApiName, recordCount, generatedFields, () => cancellationToken.isCancellationRequested,
                                           (generatedCount: number) => progress.report({ message: `${stepObjectApiName}: ${generatedCount} of ${recordCount}` }));

                if ( 'refusal' in generation ) {
                    stopText = `${this.describeNothingGenerated(objectApiName, testRecordsUse)}: ${stepObjectApiName} could not be generated. ${generation.refusal}`;
                    return;
                }
                if ( 'isCancelled' in generation ) {
                    stopText = testRecordsUse ? `${this.describeNothingGenerated(objectApiName, testRecordsUse)}: generating it was cancelled.` : `Generating the new ${objectApiName} records and the records they need first was cancelled, so none were kept.`;
                    return;
                }
                // A RUN THAT ANSWERED ANOTHER NUMBER OF RECORDS WOULD LEAVE A PARENT WITH TOO FEW OR A RECORD WITH NO PARENT
                if ( generation.records.length !== recordCount ) {
                    stopText = `${this.describeNothingGenerated(objectApiName, testRecordsUse)}: ${fakerService} generated ${generation.records.length} ${stepObjectApiName} records where ${recordCount} were asked for.`;
                    return;
                }

                generatedRecordsByStep.push(generation.records);

            }

        });

        if ( stopText === undefined && !isStillCurrent() ) {
            stopText = `${testRecordsUse ? this.describeNothingGenerated(objectApiName, testRecordsUse) : `The new ${objectApiName} records were not kept`}: the run on screen or its records changed while they were generated. Generate them again.`;
        }
        if ( stopText !== undefined ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(stopText));
            return;
        }

        // WHAT A LOOKUP CAN POINT AT: THE referenceIds OF THE NEW RECORDS OF A STEP ALREADY BUILT, ELSE THE Ids THE LOAD READ
        const newReferenceIdsByObjectApiName = new Map<string, string[]>();
        // A NEW RECORD'S TOP PARENT IS ITS NEW PARENT'S, SO THE TAG IS PASSED DOWN BY referenceId, EVEN THROUGH AN OBJECT THAT IS NOT TAGGED ITSELF
        const topParentNamesByNewReferenceId = new Map<string, string>();
        const findTopParentName = (parentId: string | undefined) => parentId === undefined ? undefined : parentNameTag?.topParentNamesByRecordId.get(parentId) ?? topParentNamesByNewReferenceId.get(parentId);
        const listParentIds = (wiredLookup: IRecipeCockpitHeldPrerequisiteLookup) => wiredLookup.chosenParents?.map(chosenParent => chosenParent.recordId)
            ?? ( wiredLookup.isNewParent ? newReferenceIdsByObjectApiName.get(wiredLookup.parentObjectApiName) : undefined )
            ?? this.listLoadedRecordIds(wiredLookup.parentObjectApiName);
        const listUsedParentIds = (wiredLookup: IRecipeCockpitHeldPrerequisiteLookup) => testRecordsUse ? listParentIds(wiredLookup).slice(0, 1) : listParentIds(wiredLookup);

        const heldSteps = plannedSteps.map((plannedStep, stepIndex): IRecipeCockpitHeldPrerequisiteStep | undefined => {

            const stepObjectApiName = plannedStep.step.objectApiName;
            const records = generatedRecordsByStep[stepIndex];
            const parentIdsByLookup = plannedStep.lookups.map((wiredLookup, lookupIndex) => {
                const parentIds = listUsedParentIds(wiredLookup);
                // THE FIRST LOOKUP IS THE ONE THE COUNT IS PER RECORD OF, WHEN THE STEP HAS ONE: ITS PARENTS EACH GET countPerParent IN A ROW. ANY OTHER TAKES ITS PARENTS IN TURN
                return lookupIndex === 0 && plannedStep.step.primaryLookupFieldApiName !== undefined
                    ? RecipeCockpitRecordCreation.spreadParentIds(parentIds, plannedStep.stepCount.countPerParent) ?? []
                    : records.map((_record, recordIndex) => parentIds[recordIndex % parentIds.length]);
            });
            if ( parentIdsByLookup.some(parentIds => parentIds.length !== records.length || parentIds.some(parentId => parentId === undefined)) ) {
                return undefined;
            }

            const referenceIds = records.map((_record, recordIndex) => `${stepObjectApiName}_Adapter_Reference_${recordIndex + 1}`);
            records.forEach((record, recordIndex) => {
                const attributes = record.attributes && typeof record.attributes === 'object' ? record.attributes as Record<string, unknown> : {};
                record.attributes = { ...attributes, referenceId: referenceIds[recordIndex] };
                plannedStep.lookups.forEach((wiredLookup, lookupIndex) => { record[wiredLookup.fieldApiName] = parentIdsByLookup[lookupIndex][recordIndex]; });
                plannedStep.plannedFields.forEach(plannedField => {
                    record[plannedField.fieldApiName] = plannedField.valueText === undefined ? plannedField.fixedValue : record[plannedField.fieldApiName] ?? null;
                });
            });
            newReferenceIdsByObjectApiName.set(stepObjectApiName, referenceIds);
            if ( parentNameTag ) {
                const topParentNames = records.map((_record, recordIndex) => parentIdsByLookup.map(parentIds => findTopParentName(parentIds[recordIndex])).find(topParentName => topParentName !== undefined));
                topParentNames.forEach((topParentName, recordIndex) => { if ( topParentName !== undefined ) { topParentNamesByNewReferenceId.set(referenceIds[recordIndex], topParentName); } });
                RecipeCockpitAdapterNewRecordsTag.applyParentNameTag(records, topParentNames, parentNameTag.plansByObjectApiName.get(stepObjectApiName));
            }

            return {
                objectApiName: stepObjectApiName,
                countPerParent: plannedStep.stepCount.countPerParent,
                lookups: plannedStep.lookups,
                columnFieldApiNames: [...plannedStep.lookups.map(wiredLookup => wiredLookup.fieldApiName), ...RecipeCockpitAdapterNewRecordsTag.listFilledFieldApiNames(plannedStep.plannedFields, parentNameTag?.plansByObjectApiName.get(stepObjectApiName), records)],
                records: records,
                adaptedRecipeFields: plannedStep.plannedFields.map(plannedField => ({ objectApiName: stepObjectApiName, fieldApiName: plannedField.fieldApiName, ...plannedField.adaptedRecipeField }))
            };

        });

        const objectStep = heldSteps[heldSteps.length - 1];
        if ( !objectStep || heldSteps.some(heldStep => heldStep === undefined) ) {
            refuse('a new record was left with no record to go under. Load the records again, then generate them again.');
            return;
        }
        const prerequisiteSteps = heldSteps.slice(0, -1) as IRecipeCockpitHeldPrerequisiteStep[];
        const underLookup = objectStep.lookups[0];

        const generatedNewRecords: IRecipeCockpitHeldNewRecords = {
            parentObjectApiName: underLookup.parentObjectApiName,
            lookupFieldApiName: underLookup.fieldApiName,
            countPerParent: countPerParent,
            columnFieldApiNames: objectStep.columnFieldApiNames,
            records: objectStep.records,
            adaptedRecipeFields: objectStep.adaptedRecipeFields,
            isOrgOnlyObject: false,
            prerequisiteRun: { steps: prerequisiteSteps, objectLookups: objectStep.lookups }
        };
        if ( testRecordsUse ) {
            return generatedNewRecords;
        }

        if ( RecipeCockpitAdapterState.heldUpdaterNewRecords?.resultKey !== heldRecords.resultKey ) {
            RecipeCockpitAdapterState.heldUpdaterNewRecords = { resultKey: heldRecords.resultKey, byObjectApiName: new Map() };
        }
        RecipeCockpitAdapterState.heldUpdaterNewRecords.byObjectApiName.set(objectApiName, generatedNewRecords);

        const firstPage = this.buildPage(objectApiName, 0);
        if ( !firstPage ) {
            return;
        }

        const newRecordsMessage: IRecipeCockpitUpdaterNewRecordsMessage = {
            command: 'updaterNewRecords',
            renderSequence: renderSequence,
            treeKey: treeKey,
            objectApiName: objectApiName,
            parentObjectApiName: underLookup.parentObjectApiName,
            lookupFieldApiName: underLookup.fieldApiName,
            countPerParent: countPerParent,
            recordCount: objectStep.records.length,
            pageCount: Math.ceil(objectStep.records.length / RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE),
            columns: firstPage.columns,
            rows: firstPage.rows,
            prerequisites: prerequisiteSteps.map((prerequisiteStep, stepIndex) => {
                const tablePage = RecipeCockpitQuery.buildTablePage(prerequisiteStep.records, prerequisiteStep.columnFieldApiNames, [], 0, RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE);
                return { objectApiName: prerequisiteStep.objectApiName, recordCount: prerequisiteStep.records.length, countText: describeCount(stepCounts[stepIndex]), columns: tablePage.columns, rows: tablePage.rows };
            })
        };
        panelState.updaterNewRecordsMessages = [...( panelState.updaterNewRecordsMessages ?? [] ).filter(heldMessage => heldMessage.objectApiName !== objectApiName), newRecordsMessage];
        hub.postToPanel(cockpitPanel, newRecordsMessage);

        VSCodeWorkspaceService.showInformationMessage(RecipeYamlScalar.escapeForNotification(
            `Generated ${describeRecords(totalRecordCount, 'new')}: ${plannedSteps.map(plannedStep => `${plannedStep.stepCount.recordCount} ${plannedStep.step.objectApiName}`).join(', ')}. Nothing was written to the org.`));

    }

    // WHAT A LOOKUP OF NEW RECORDS HOLDS, AS A CONFIRMATION SAYS IT: A NEW RECORD OF THE RUN, A CHOSEN RECORD BY NAME (#822), OR A LOADED ONE
    static describeHeldLookup(heldLookup: IRecipeCockpitHeldPrerequisiteLookup): string {
        if ( heldLookup.chosenParents ) {
            return `the Id of a chosen ${heldLookup.parentObjectApiName} record: ${LookupSourceReason.describeChosenRecords(heldLookup.chosenParents.map(chosenParent => chosenParent.name))}`;
        }
        return heldLookup.isNewParent ? `a new ${heldLookup.parentObjectApiName} record of this run` : `the Id of a loaded ${heldLookup.parentObjectApiName} record`;
    }

    // A CONFIRMATION'S Parents SECTION (#822, #838): EVERY LOOKUP OF ONE OBJECT AND ITS SOURCE, A CHOSEN ONE WITH ITS RECORDS' NAMES, AN OPTIONAL ONE LEFT EMPTY SAID SO
    private static buildLookupSourcesSection(objectApiName: string, lookupOffers: ReadonlyArray<{ fieldApiName: string; parentObjectApiName: string; source?: NewRecordLookupSource }>,
                                             chosenRecordsByFieldApiName: ReadonlyMap<string, IRecipeCockpitFoundRecord[]>) {
        return {
            title: `${RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCES_HEADING} of ${objectApiName}`,
            count: lookupOffers.length,
            lines: lookupOffers.map(lookupOffer => {
                const sourceLabel = RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_LABELS[lookupOffer.source ?? 'empty'];
                const chosenRecords = lookupOffer.source === 'chosen' ? chosenRecordsByFieldApiName.get(lookupOffer.fieldApiName) ?? [] : [];
                return `  ${lookupOffer.fieldApiName} → ${lookupOffer.parentObjectApiName} -- ${sourceLabel}${chosenRecords.length > 0 ? `: ${LookupSourceReason.describeChosenRecords(chosenRecords.map(chosenRecord => chosenRecord.name))}` : ''}`;
            })
        };
    }

    // THE Ids OF AN OBJECT'S LOADED RECORDS, IN LOAD ORDER
    private static listLoadedRecordIds(objectApiName: string): string[] {
        return ( RecipeCockpitAdapterState.heldUpdaterRecords?.recordsByObjectApiName.get(objectApiName) ?? [] ).flatMap(loadedRecord => {
            const loadedRecordId = RecipeCockpitQuery.readLinkedRecordId(loadedRecord, 'Id');
            return loadedRecordId === undefined ? [] : [loadedRecordId];
        });
    }

    // AN EXPRESSION IS PLANNED AS THE DOUBLE-QUOTED SCALAR A RECIPE HOLDS IT AS; A CONFIRMATION SHOWS THE EXPRESSION ITSELF
    private static readScalarText(valueText: string): string {
        try {
            const scalarValue: unknown = JSON.parse(valueText);
            return typeof scalarValue === 'string' ? scalarValue : valueText;
        } catch {
            return valueText;
        }
    }

    // ONE PAGE OF AN OBJECT'S NEW RECORDS, CUT FROM THE RECORDS THE HOST HOLDS: THE PARENT'S Id FIRST, THEN THE FIELDS FILLED
    static buildPage(objectApiName: string, pageIndex: number): { columns: string[]; rows: string[][] } | undefined {

        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const heldNewRecords = RecipeCockpitAdapterState.heldUpdaterNewRecords;
        const objectNewRecords = heldRecords && heldNewRecords?.resultKey === heldRecords.resultKey ? heldNewRecords.byObjectApiName.get(objectApiName) : undefined;

        if ( !objectNewRecords || pageIndex < 0 || pageIndex * RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE >= objectNewRecords.records.length ) {
            return undefined;
        }

        const tablePage = RecipeCockpitQuery.buildTablePage(objectNewRecords.records, objectNewRecords.columnFieldApiNames, [], pageIndex, RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE);

        return { columns: tablePage.columns, rows: tablePage.rows };

    }

    static postPage(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel, pageAction: NewRecordsPageAction) {

        const page = this.buildPage(pageAction.objectApiName, pageAction.pageIndex);
        if ( !page ) {
            return;
        }

        const pageMessage: IRecipeCockpitUpdaterNewRecordsPageMessage = {
            command: 'updaterNewRecordsPage',
            renderSequence: pageAction.renderSequence,
            treeKey: pageAction.treeKey,
            objectApiName: pageAction.objectApiName,
            pageIndex: pageAction.pageIndex,
            rows: page.rows
        };
        hub.postToPanel(cockpitPanel, pageMessage);

    }

}
