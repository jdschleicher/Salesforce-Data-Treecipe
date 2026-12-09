import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { DatasetInsertAttemptService } from '../../DatasetInsertAttemptService/DatasetInsertAttemptService';
import { RecipeCockpitAdapterRunRecord } from '../RecipeCockpitAdapterRunRecord';
import { INewRecordInsertResults } from '../RecipeCockpitNewRecordInsert';

const STARTED_AT = new Date('2026-10-25T14:30:05.000Z');
const FINISHED_AT = new Date('2026-10-25T14:30:09.000Z');
const ORG = { username: 'qa@example.com.qa', alias: 'qa' };

const buildInsertResults = (resultsChanges: Partial<INewRecordInsertResults> = {}): INewRecordInsertResults => ({
    orgUsername: ORG.username,
    treeFolderName: 'Account',
    objectApiName: 'Contact',
    parentObjectApiName: 'Account',
    lookupFieldApiName: 'AccountId',
    startedAt: STARTED_AT.toISOString(),
    allOrNone: true,
    outcome: 'completed',
    requestedRecordCount: 3,
    failedRecordCount: 0,
    insertedRecordIds: ['003000000000001AAA', '003000000000002AAA', '003000000000003AAA'],
    requests: [{ requestNumber: 1, results: [] }] as unknown as INewRecordInsertResults['requests'],
    ...resultsChanges
});

describe('RecipeCockpitAdapterRunRecord (#810)', () => {

    describe('an update', () => {

        it('leaves nothing when no request was sent', () => {
            expect(RecipeCockpitAdapterRunRecord.readUpdateOutcome({ outcome: 'stopped', isAnyRequestSent: false, updatedRecordCount: 0, failedRecordCount: 0 }, true)).toBeUndefined();
        });

        it('counts the records updated when it landed', () => {
            const runOutcome = RecipeCockpitAdapterRunRecord.readUpdateOutcome({ outcome: 'completed', isAnyRequestSent: true, updatedRecordCount: 5, failedRecordCount: 1 }, false);

            expect(runOutcome).toEqual({ outcome: 'completed', isRolledBack: false, isAllOrNone: false, savedRecordCount: 5, failedRecordCount: 1, isInterrupted: false });
            expect(RecipeCockpitAdapterRunRecord.isNothingLanded(runOutcome)).toBe(false);
        });

        it('holds no updated record after a set-back, and is interrupted when a record could not be set back', () => {
            const setBack = RecipeCockpitAdapterRunRecord.readUpdateOutcome({ outcome: 'stopped', isAnyRequestSent: true, updatedRecordCount: 3, failedRecordCount: 2, putBack: { failedRecordCount: 0 } }, true);
            const partlySetBack = RecipeCockpitAdapterRunRecord.readUpdateOutcome({ outcome: 'stopped', isAnyRequestSent: true, updatedRecordCount: 3, failedRecordCount: 2, putBack: { failedRecordCount: 2 } }, true);

            expect(setBack).toMatchObject({ isRolledBack: true, savedRecordCount: 0, isInterrupted: false });
            expect(partlySetBack).toMatchObject({ isRolledBack: true, savedRecordCount: 2, isInterrupted: true });
            expect(RecipeCockpitAdapterRunRecord.isNothingLanded(setBack)).toBe(true);
        });

    });

    describe('an insert', () => {

        it('leaves nothing when no object of the run sent a request', () => {
            expect(RecipeCockpitAdapterRunRecord.readInsertOutcome([buildInsertResults({ outcome: 'notSent', requests: [], insertedRecordIds: [] })])).toBeUndefined();
        });

        it('adds up every object of a chain that completed', () => {
            const runOutcome = RecipeCockpitAdapterRunRecord.readInsertOutcome([buildInsertResults(), buildInsertResults({ objectApiName: 'Case', insertedRecordIds: ['500000000000001AAA'] })]);

            expect(runOutcome).toEqual({ outcome: 'completed', isRolledBack: false, isAllOrNone: true, savedRecordCount: 4, failedRecordCount: 0, isInterrupted: false });
            expect(RecipeCockpitAdapterRunRecord.isNothingLanded(runOutcome)).toBe(false);
        });

        it('is nothing landed when every record failed without all-or-none', () => {
            const runOutcome = RecipeCockpitAdapterRunRecord.readInsertOutcome([buildInsertResults({ allOrNone: false, insertedRecordIds: [], failedRecordCount: 3 })]);

            expect(runOutcome).toMatchObject({ outcome: 'completed', savedRecordCount: 0, failedRecordCount: 3 });
            expect(RecipeCockpitAdapterRunRecord.isNothingLanded(runOutcome)).toBe(true);
        });

        it('reads a chain that stopped as stopped and rolled back, the object never sent left out', () => {
            const rollback = { deletedRecordIds: ['003000000000001AAA'], failedRecords: [] };
            const runOutcome = RecipeCockpitAdapterRunRecord.readInsertOutcome([
                buildInsertResults({ outcome: 'rolledBack', insertedRecordIds: [], rollback: rollback }),
                buildInsertResults({ objectApiName: 'Case', outcome: 'stopped', insertedRecordIds: [], failedRecordCount: 1 }),
                buildInsertResults({ objectApiName: 'Task', outcome: 'notSent', requests: [], insertedRecordIds: [] })
            ]);

            expect(runOutcome).toEqual({ outcome: 'stopped', isRolledBack: true, isAllOrNone: true, savedRecordCount: 0, failedRecordCount: 1, isInterrupted: false });
        });

        it('is cancelled when an object was, and interrupted when a record it inserted could not be deleted', () => {
            const runOutcome = RecipeCockpitAdapterRunRecord.readInsertOutcome([buildInsertResults({ outcome: 'cancelled', insertedRecordIds: ['003000000000001AAA'], rollback: { deletedRecordIds: [], failedRecords: [] } })]);

            expect(runOutcome).toMatchObject({ outcome: 'cancelled', isRolledBack: true, savedRecordCount: 1, isInterrupted: true });
            expect(RecipeCockpitAdapterRunRecord.isNothingLanded(runOutcome)).toBe(true);
        });

    });

    describe('the summary', () => {

        let datasetFolderPath: string;

        beforeEach(() => {
            datasetFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'adapterRunRecord-'));
        });

        afterEach(() => {
            fs.rmSync(datasetFolderPath, { recursive: true, force: true });
        });

        const runOutcome = RecipeCockpitAdapterRunRecord.readInsertOutcome([buildInsertResults()]);

        it('is written into the data set the run wrote, where the row\'s reader finds it', () => {
            expect(RecipeCockpitAdapterRunRecord.writeSummary({ isWritten: true, datasetFolderPath: datasetFolderPath }, runOutcome, 'adapterInsert', ORG, STARTED_AT, FINISHED_AT)).toBe(true);

            expect(DatasetInsertAttemptService.readLatestAttempt(datasetFolderPath)).toEqual({
                lastInsert: { status: 'succeeded', attemptTimestamp: '2026-10-25T14-30-05', orgLabel: 'qa', savedRecordCount: 3, failedRecordCount: 0, adapterStep: 'adapterInsert' }
            });
        });

        it.each([
            ['no data set was written', undefined],
            ['the data set was refused', { isWritten: false as const, refusal: 'the card has no recipe.' }],
            ['the data set folder is gone', { isWritten: true as const, datasetFolderPath: path.join(os.tmpdir(), 'adapterRunRecord-missing') }]
        ])('answers false and throws nothing when %s', (_caseName, adaptedRun) => {
            expect(RecipeCockpitAdapterRunRecord.writeSummary(adaptedRun, runOutcome, 'adapterInsert', ORG, STARTED_AT, FINISHED_AT)).toBe(false);
        });

    });

    it('records a run\'s files by name, leaving out one that was not written', () => {
        expect(RecipeCockpitAdapterRunRecord.toRunFiles('UpdateAttempts', [path.join('tree', 'RunArtifacts', 'UpdateAttempts', '20261025-143005-before.json'), undefined]))
            .toEqual([{ kind: 'UpdateAttempts', fileName: '20261025-143005-before.json' }]);
    });

    it('imports no vscode', () => {
        expect(fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitAdapterRunRecord.ts'), 'utf8')).not.toMatch(/from 'vscode'/);
    });

});
