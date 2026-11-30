import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
    INewRecordInsertResults,
    RECIPE_COCKPIT_NEW_RECORD_INSERT_REQUEST_RECORD_LIMIT,
    RecipeCockpitNewRecordInsert
} from '../RecipeCockpitNewRecordInsert';
import { ICreateDescribeField, ICreateObjectDescribe } from '../RecipeCockpitRecordCreation';
import { RecipeCockpitRunArtifacts } from '../../RunArtifacts/RecipeCockpitRunArtifacts';

const describeField = (fieldApiName: string, overrides: Partial<ICreateDescribeField> = {}): ICreateDescribeField => ({
    fieldApiName: fieldApiName, fieldType: 'string', referenceTo: [], isNillable: true, isCreateable: true, isDefaultedOnCreate: false, ...overrides
});

const describeContact = (fields: ICreateDescribeField[], isCreateable = true): ICreateObjectDescribe => ({ objectApiName: 'Contact', isCreateable: isCreateable, fields: fields });

const ACCOUNT_LOOKUP = describeField('AccountId', { fieldType: 'reference', referenceTo: ['Account'] });
const recordId = (prefix: string, recordIndex: number) => `${prefix}${String(recordIndex).padStart(15, '0')}`;

describe('RecipeCockpitNewRecordInsert, the rules of the Treecipe Adapter\'s insert of new records (#725)', () => {

    describe('findInsertReason', () => {

        const findReason = (sentFieldApiNames: string[], describe?: ICreateObjectDescribe, describeFailureMessage?: string) =>
            RecipeCockpitNewRecordInsert.findInsertReason({ objectApiName: 'Contact', sentFieldApiNames: sentFieldApiNames, describe: describe, describeFailureMessage: describeFailureMessage });

        it('gives no reason when the object is createable, every field sent is createable and every required field is sent', () => {

            expect(findReason(['AccountId', 'LastName'], describeContact([ACCOUNT_LOOKUP, describeField('LastName', { isNillable: false })]))).toBeUndefined();

        });

        it('matches a field name whatever its case, as Salesforce does', () => {

            expect(findReason(['accountid', 'LASTNAME'], describeContact([ACCOUNT_LOOKUP, describeField('LastName', { isNillable: false })]))).toBeUndefined();

        });

        it('refuses an object the org could not describe, with the org\'s reason', () => {

            expect(findReason(['AccountId'], undefined, 'NOT_FOUND')).toBe('Contact could not be described in the org: NOT_FOUND.');
            expect(findReason(['AccountId'], undefined)).toBe('Contact could not be described in the org.');

        });

        it('refuses an object this user cannot create records of', () => {

            expect(findReason(['AccountId'], describeContact([ACCOUNT_LOOKUP], false))).toBe('Contact records cannot be created by this user in the org.');

        });

        it('refuses a field the org does not have, naming the object and the field', () => {

            expect(findReason(['AccountId', 'Nickname__c'], describeContact([ACCOUNT_LOOKUP])))
                .toBe('Contact.Nickname__c is not in the org. Deploy it first from Troubleshooting → Fields, or untick it and generate the records again.');

        });

        it('refuses a field this user cannot set on a new record', () => {

            expect(findReason(['AccountId', 'Score__c'], describeContact([ACCOUNT_LOOKUP, describeField('Score__c', { isCreateable: false })])))
                .toBe('Contact.Score__c cannot be set by this user on a new record in the org. Untick it and generate the records again.');

        });

        it('refuses a required field that is not in the records, naming the object and the field', () => {

            expect(findReason(['AccountId'], describeContact([ACCOUNT_LOOKUP, describeField('LastName', { isNillable: false })])))
                .toBe('Contact.LastName is required in the org and is not in the generated records. Tick it in Generate new records and generate them again.');

        });

        it('leaves a required field the org fills itself to the org', () => {

            expect(findReason(['AccountId'], describeContact([ACCOUNT_LOOKUP, describeField('OwnerId', { fieldType: 'reference', referenceTo: ['User'], isNillable: false, isDefaultedOnCreate: true })]))).toBeUndefined();

        });

        it('refuses another lookup the org requires, since a new record is given only the lookup to its loaded parent', () => {

            const requiredLookup = describeField('Campaign__c', { fieldType: 'reference', referenceTo: ['Campaign'], isNillable: false });

            expect(findReason(['AccountId'], describeContact([ACCOUNT_LOOKUP, requiredLookup])))
                .toBe('Contact.Campaign__c is a lookup the org requires, and a new record is given only the lookup to its loaded parent. The Treecipe Adapter cannot fill it yet.');

        });

    });

    describe('isEveryParentLoaded', () => {

        const loadedParentRecordIds = [recordId('001', 0), recordId('001', 1)];

        it('holds when every record\'s lookup is the Id of a loaded parent', () => {

            expect(RecipeCockpitNewRecordInsert.isEveryParentLoaded([{ AccountId: recordId('001', 0) }, { AccountId: recordId('001', 1) }], 'AccountId', loadedParentRecordIds)).toBe(true);

        });

        it('fails for an Id that was not loaded, a lookup with no value and a value that is not text', () => {

            expect(RecipeCockpitNewRecordInsert.isEveryParentLoaded([{ AccountId: recordId('001', 9) }], 'AccountId', loadedParentRecordIds)).toBe(false);
            expect(RecipeCockpitNewRecordInsert.isEveryParentLoaded([{ LastName: 'No parent' }], 'AccountId', loadedParentRecordIds)).toBe(false);
            expect(RecipeCockpitNewRecordInsert.isEveryParentLoaded([{ AccountId: 7 }], 'AccountId', loadedParentRecordIds)).toBe(false);

        });

    });

    describe('the records one request carries', () => {

        it('sends the type and the fields filled, without the referenceId, and null for a field with no value', () => {

            const records = [{ attributes: { type: 'Contact', referenceId: 'Contact_Adapter_Reference_1' }, AccountId: recordId('001', 0), LastName: 'Ada', Nickname__c: undefined, Extra: 'not sent' }];

            expect(RecipeCockpitNewRecordInsert.buildRequestRecords('Contact', ['AccountId', 'LastName', 'Nickname__c'], records))
                .toEqual([{ attributes: { type: 'Contact' }, AccountId: recordId('001', 0), LastName: 'Ada', Nickname__c: null }]);

        });

        it('splits the records into requests of at most 200', () => {

            const requests = RecipeCockpitNewRecordInsert.splitIntoRequests(Array.from({ length: 401 }, (_value, recordIndex) => recordIndex));

            expect(RECIPE_COCKPIT_NEW_RECORD_INSERT_REQUEST_RECORD_LIMIT).toBe(200);
            expect(requests.map(request => request.length)).toEqual([200, 200, 1]);
            expect(requests[2]).toEqual([400]);

        });

        it('names a record by its referenceId, or by its place when it has none', () => {

            expect(RecipeCockpitNewRecordInsert.readReferenceId({ attributes: { referenceId: 'Contact_Adapter_Reference_3' } }, 2)).toBe('Contact_Adapter_Reference_3');
            expect(RecipeCockpitNewRecordInsert.readReferenceId({}, 2)).toBe('record 3');

        });

    });

    describe('readRequestResults', () => {

        const referenceIds = ['first', 'second'];

        it('reads a success with its Id and a failure with its errors, in the order sent', () => {

            const results = RecipeCockpitNewRecordInsert.readRequestResults(referenceIds, [
                { id: recordId('003', 1), success: true, errors: [] },
                { success: false, errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'Required fields are missing: [LastName]', fields: ['LastName', 7] }, 'not an error'] }
            ]);

            expect(results).toEqual([
                { referenceId: 'first', isSuccess: true, recordId: recordId('003', 1), errors: [] },
                { referenceId: 'second', isSuccess: false, errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'Required fields are missing: [LastName]', fields: ['LastName'] }, { statusCode: 'UNKNOWN', message: '', fields: [] }] }
            ]);

        });

        it.each([
            ['is not a list', { success: true }],
            ['is a list of another length', [{ id: recordId('003', 1), success: true, errors: [] }]]
        ])('cannot read an answer that %s, so no record of the request can be named', (_caseName, saveResults) => {

            expect(RecipeCockpitNewRecordInsert.readRequestResults(referenceIds, saveResults)).toBeUndefined();

        });

        it.each([
            ['is not an object', 'saved'],
            ['says success with no Id', { success: true }],
            ['says success with something that is not a Salesforce Id', { id: '003\' OR Name != \'', success: true }],
            ['says neither success nor failure', { id: recordId('003', 2) }]
        ])('keeps every readable entry and marks one that %s uncertain, since the org may hold it', (_caseName, unreadableEntry) => {

            expect(RecipeCockpitNewRecordInsert.readRequestResults(referenceIds, [{ id: recordId('003', 1), success: true }, unreadableEntry])).toEqual([
                { referenceId: 'first', isSuccess: true, recordId: recordId('003', 1), errors: [] },
                { referenceId: 'second', isSuccess: false, errors: [{ statusCode: 'UNREADABLE_RESULT', message: 'The org returned no readable result for this record.', fields: [] }], isUncertain: true }
            ]);

        });

        it('caps what it keeps of an error: ten errors a record, twenty fields an error, a thousand characters a text', () => {

            const [result] = RecipeCockpitNewRecordInsert.readRequestResults(['first'], [{
                success: false,
                errors: Array.from({ length: 12 }, () => ({ statusCode: 'FIELD_CUSTOM_VALIDATION_EXCEPTION', message: 'x'.repeat(5000), fields: Array.from({ length: 30 }, (_value, fieldIndex) => `Field_${fieldIndex}__c`) }))
            }])!;

            expect(result.errors).toHaveLength(10);
            expect(result.errors[0].message).toBe(`${'x'.repeat(1000)}…`);
            expect(result.errors[0].fields).toHaveLength(20);

        });

        it('tells a record\'s own failure from one all-or-none rolled back with it, and from an uncertain one', () => {

            const failure = (statusCodes: string[], isUncertain = false) => ({ referenceId: 'r', isSuccess: false, errors: statusCodes.map(statusCode => ({ statusCode: statusCode, message: '', fields: [] })), ...( isUncertain ? { isUncertain: true as const } : {} ) });

            expect(RecipeCockpitNewRecordInsert.isOwnFailure(failure(['REQUIRED_FIELD_MISSING']))).toBe(true);
            expect(RecipeCockpitNewRecordInsert.isOwnFailure(failure(['ALL_OR_NONE_OPERATION_ROLLED_BACK']))).toBe(false);
            expect(RecipeCockpitNewRecordInsert.isOwnFailure(failure(['UNREADABLE_RESULT'], true))).toBe(false);
            expect(RecipeCockpitNewRecordInsert.isOwnFailure({ referenceId: 'r', isSuccess: true, recordId: recordId('003', 1), errors: [] })).toBe(false);

        });

    });

    describe('the delete answers', () => {

        const recordIds = [recordId('003', 1), recordId('003', 2)];

        it('reads which records were deleted and why another was not', () => {

            expect(RecipeCockpitNewRecordInsert.readDeleteResults(recordIds, [
                { id: recordIds[0], success: true, errors: [] },
                { id: recordIds[1], success: false, errors: [{ statusCode: 'DELETE_FAILED', message: 'A trigger blocked the delete', fields: [] }] }
            ])).toEqual([
                { recordId: recordIds[0], isDeleted: true, errors: [] },
                { recordId: recordIds[1], isDeleted: false, errors: [{ statusCode: 'DELETE_FAILED', message: 'A trigger blocked the delete', fields: [] }] }
            ]);

        });

        it('counts nothing as deleted when the answer cannot be read', () => {

            const results = RecipeCockpitNewRecordInsert.readDeleteResults(recordIds, { done: true });

            expect(results.map(result => result.isDeleted)).toEqual([false, false]);
            expect(results[0].errors[0].statusCode).toBe('UNREADABLE_RESULT');

        });

        it('fails every record of a delete request that threw, with its error', () => {

            expect(RecipeCockpitNewRecordInsert.failDeleteRequest(recordIds, 'socket hang up')).toEqual(recordIds.map(failedRecordId => ({
                recordId: failedRecordId, isDeleted: false, errors: [{ statusCode: 'REQUEST_FAILED', message: 'socket hang up', fields: [] }]
            })));

        });

    });

    describe('the search for the records of a request the org never answered', () => {

        const userId = recordId('005', 1);

        it('asks for the object\'s records under the parents given that the run\'s user created, with no time bound, each parent once', () => {

            expect(RecipeCockpitNewRecordInsert.buildParentRecordQueries('Contact', 'AccountId', [recordId('001', 0), recordId('001', 0), recordId('001', 1)], userId)).toEqual([
                `SELECT Id FROM Contact WHERE AccountId IN ('${recordId('001', 0)}', '${recordId('001', 1)}') AND CreatedById = '${userId}'`
            ]);

        });

        it('names at most 100 parents in one query', () => {

            const parentRecordIds = Array.from({ length: 150 }, (_value, parentIndex) => recordId('001', parentIndex));
            const queries = RecipeCockpitNewRecordInsert.buildParentRecordQueries('Contact', 'AccountId', parentRecordIds, userId)!;

            expect(queries).toHaveLength(2);
            expect(queries[0]).toContain(`'${recordId('001', 99)}')`);
            expect(queries[1]).toContain(`IN ('${recordId('001', 100)}'`);

        });

        it.each([
            ['an object name that is not an api name', ['Contact WHERE Id != null', 'AccountId', [recordId('001', 0)], userId]],
            ['a lookup name that is not an api name', ['Contact', 'AccountId = null OR Name', [recordId('001', 0)], userId]],
            ['a parent Id that is not an Id', ['Contact', 'AccountId', ['\') OR (Name != \''], userId]],
            ['a user Id that is not an Id', ['Contact', 'AccountId', [recordId('001', 0)], '\' OR Name != \'']],
            ['no parent at all', ['Contact', 'AccountId', [], userId]]
        ] as Array<[string, [string, string, string[], string]]>)('builds no query for %s', (_caseName, [objectApiName, lookupFieldApiName, parentRecordIds, createdByUserId]) => {

            expect(RecipeCockpitNewRecordInsert.buildParentRecordQueries(objectApiName, lookupFieldApiName, parentRecordIds, createdByUserId)).toBeUndefined();

        });

        it('reads each record\'s Id once, and nothing from a list with a record that has no Salesforce Id', () => {

            expect(RecipeCockpitNewRecordInsert.readRecordIds([{ Id: recordId('003', 1) }, { Id: recordId('003', 2) }, { Id: recordId('003', 1) }])).toEqual([recordId('003', 1), recordId('003', 2)]);
            expect(RecipeCockpitNewRecordInsert.readRecordIds([{ Id: recordId('003', 1) }, { Id: 'not-an-id' }])).toBeUndefined();
            expect(RecipeCockpitNewRecordInsert.readRecordIds(['none'])).toBeUndefined();

        });

        it('keeps only the records that were not there before the run and that no answer of the run already named', () => {

            const recordIdsBeforeRun = new Set([recordId('003', 1)]);
            const knownRecordIds = new Set([recordId('003', 2)]);

            expect(RecipeCockpitNewRecordInsert.selectNewRecordIds([recordId('003', 1), recordId('003', 2), recordId('003', 3)], recordIdsBeforeRun, knownRecordIds)).toEqual([recordId('003', 3)]);

        });

    });

    describe('the results file', () => {

        let temporaryRoot: string;
        let workspaceRoot: string;

        const buildResults = (overrides: Partial<INewRecordInsertResults> = {}): INewRecordInsertResults => ({
            orgUsername: 'qa@example.com.qa', treeFolderName: 'Account-thru-Contact', objectApiName: 'Contact', parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId',
            startedAt: '2026-11-29T10:15:30.000Z', allOrNone: false, outcome: 'running', requestedRecordCount: 2, failedRecordCount: 0, insertedRecordIds: [], requests: [], ...overrides
        });

        const resolveLocation = () => {
            const treeFolderPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', 'run-1', 'Account-thru-Contact');
            fs.mkdirSync(treeFolderPath, { recursive: true });
            return { workspaceRoot: workspaceRoot, treeFolderPath: treeFolderPath, folderPath: path.join(treeFolderPath, 'RunArtifacts') };
        };

        beforeEach(() => {
            temporaryRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-new-record-insert-')));
            workspaceRoot = path.join(temporaryRoot, 'workspace');
            fs.mkdirSync(workspaceRoot);
        });

        afterEach(() => {
            fs.rmSync(temporaryRoot, { recursive: true, force: true });
        });

        it('is created under the tree\'s RunArtifacts/InsertAttempts, named for the time and the object, before anything is sent', () => {

            const location = resolveLocation();
            const resultsFilePath = RecipeCockpitNewRecordInsert.createResultsFile(location, buildResults(), new Date('2026-11-29T10:15:30Z'))!;

            expect(path.relative(location.folderPath, resultsFilePath)).toBe(path.join('InsertAttempts', '20261129-101530-Contact-insert-results.json'));
            expect(JSON.parse(fs.readFileSync(resultsFilePath, 'utf8'))).toEqual(buildResults());
            expect(RecipeCockpitRunArtifacts.isGitIgnored(location)).toBe(true);

        });

        it('never overwrites the file of another run in the same second', () => {

            const location = resolveLocation();
            const date = new Date('2026-11-29T10:15:30Z');
            const firstFilePath = RecipeCockpitNewRecordInsert.createResultsFile(location, buildResults({ requestedRecordCount: 1 }), date)!;
            const secondFilePath = RecipeCockpitNewRecordInsert.createResultsFile(location, buildResults({ requestedRecordCount: 2 }), date)!;

            expect(path.basename(secondFilePath)).toBe('20261129-101530-2-Contact-insert-results.json');
            expect(JSON.parse(fs.readFileSync(firstFilePath, 'utf8')).requestedRecordCount).toBe(1);

        });

        it('is not created for an object name that is not an api name', () => {

            expect(RecipeCockpitNewRecordInsert.createResultsFile(resolveLocation(), buildResults({ objectApiName: '../Contact' }), new Date())).toBeUndefined();

        });

        it('is not created when its folder cannot be made, when the write fails, or when 20 runs already took the second', () => {

            const location = resolveLocation();
            const date = new Date('2026-11-29T10:15:30Z');

            const makeFolder = jest.spyOn(RecipeCockpitRunArtifacts, 'makeFolder').mockReturnValue(false);
            expect(RecipeCockpitNewRecordInsert.createResultsFile(location, buildResults(), date)).toBeUndefined();
            makeFolder.mockRestore();

            const writeFile = jest.spyOn(fs, 'writeFileSync').mockImplementation(() => { throw Object.assign(new Error('read-only file system'), { code: 'EROFS' }); });
            expect(RecipeCockpitNewRecordInsert.createResultsFile(location, buildResults(), date)).toBeUndefined();
            writeFile.mockImplementation(() => { throw Object.assign(new Error('file exists'), { code: 'EEXIST' }); });
            expect(RecipeCockpitNewRecordInsert.createResultsFile(location, buildResults(), date)).toBeUndefined();
            // ONE TRY WHEN THE WRITE FAILED OUTRIGHT, THEN TWENTY NAMES TRIED FOR THE SECOND
            expect(writeFile.mock.calls.filter(([filePath]) => String(filePath).endsWith('-Contact-insert-results.json'))).toHaveLength(21);

        });

        it('answers false when the file is gone, so the notification offers no button for it', () => {

            const resultsFilePath = RecipeCockpitNewRecordInsert.createResultsFile(resolveLocation(), buildResults(), new Date())!;
            fs.rmSync(resultsFilePath);

            expect(RecipeCockpitNewRecordInsert.rewriteResultsFile(resultsFilePath, workspaceRoot, buildResults())).toBe(false);

        });

        it('is not written again through a second name given to the file', () => {

            const resultsFilePath = RecipeCockpitNewRecordInsert.createResultsFile(resolveLocation(), buildResults(), new Date())!;
            fs.linkSync(resultsFilePath, path.join(temporaryRoot, 'second-name.json'));

            expect(RecipeCockpitNewRecordInsert.rewriteResultsFile(resultsFilePath, workspaceRoot, buildResults({ insertedRecordIds: [recordId('003', 1)] }))).toBe(false);
            expect(JSON.parse(fs.readFileSync(resultsFilePath, 'utf8')).insertedRecordIds).toEqual([]);

        });

        it('is written again with the Ids as they land, shorter than before without a trace of the longer text', () => {

            const resultsFilePath = RecipeCockpitNewRecordInsert.createResultsFile(resolveLocation(), buildResults({ insertedRecordIds: [recordId('003', 1), recordId('003', 2)] }), new Date())!;

            expect(RecipeCockpitNewRecordInsert.rewriteResultsFile(resultsFilePath, workspaceRoot, buildResults())).toBe(true);
            expect(JSON.parse(fs.readFileSync(resultsFilePath, 'utf8')).insertedRecordIds).toEqual([]);

        });

        it('is written again with the Ids as they land', () => {

            const resultsFilePath = RecipeCockpitNewRecordInsert.createResultsFile(resolveLocation(), buildResults(), new Date())!;

            expect(RecipeCockpitNewRecordInsert.rewriteResultsFile(resultsFilePath, workspaceRoot, buildResults({ insertedRecordIds: [recordId('003', 1)] }))).toBe(true);
            expect(JSON.parse(fs.readFileSync(resultsFilePath, 'utf8')).insertedRecordIds).toEqual([recordId('003', 1)]);

        });

        it('is not written again through a link put in its place, or outside the workspace', () => {

            const resultsFilePath = RecipeCockpitNewRecordInsert.createResultsFile(resolveLocation(), buildResults(), new Date())!;
            const outsideFilePath = path.join(temporaryRoot, 'outside.json');
            fs.writeFileSync(outsideFilePath, 'untouched');
            fs.rmSync(resultsFilePath);
            fs.symlinkSync(outsideFilePath, resultsFilePath);

            expect(RecipeCockpitNewRecordInsert.rewriteResultsFile(resultsFilePath, workspaceRoot, buildResults())).toBe(false);
            expect(RecipeCockpitNewRecordInsert.rewriteResultsFile(outsideFilePath, workspaceRoot, buildResults())).toBe(false);
            expect(fs.readFileSync(outsideFilePath, 'utf8')).toBe('untouched');

        });

    });

});
