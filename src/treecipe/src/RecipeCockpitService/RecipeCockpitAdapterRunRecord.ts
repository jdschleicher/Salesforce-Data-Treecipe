import * as path from 'path';

import {
    DatasetInsertAttemptService,
    InsertAttemptAdapterStep,
    InsertAttemptOutcome
} from '../DatasetInsertAttemptService/DatasetInsertAttemptService';
import { DatasetSourceAdapterRunFileKind, IDatasetSourceAdapterRunFile } from '../DatasetSourceService/DatasetSourceService';
import { RecipeCockpitAdaptedRunWrite } from './RecipeCockpitAdaptedDataset';
import { INewRecordInsertResults } from './RecipeCockpitNewRecordInsert';

/*
    What every Treecipe Adapter run that reached the org leaves in Previously Used Data Sets (#810):
    how the run ended, in the summary an insert of a data set writes (#469), so the row's status,
    org, counts and journey are read by the one reader. The update, the insert of new records and
    the insert with prerequisites each hand in what the org answered. No vscode.
*/

// HOW A RUN ENDED, IN THE SUMMARY'S TERMS. savedRecordCount IS WHAT THE ORG STILL HOLDS OF THE RUN, AFTER ANY SET-BACK OR DELETE
export interface IAdapterRunOutcome {
    outcome: InsertAttemptOutcome;
    isRolledBack: boolean;
    isAllOrNone: boolean;
    savedRecordCount: number;
    failedRecordCount: number;
    // THE RUN STOPPED AND COULD NOT UNDO EVERYTHING IT WROTE
    isInterrupted: boolean;
}

export interface IAdapterRunOrg {
    username: string;
    alias?: string;
}

// THE PART OF AN UPDATE'S SEND RESULT THE SUMMARY IS READ FROM
export interface IAdapterUpdateSendResult {
    outcome: InsertAttemptOutcome;
    isAnyRequestSent: boolean;
    updatedRecordCount: number;
    failedRecordCount: number;
    putBack?: { failedRecordCount: number };
}

export class RecipeCockpitAdapterRunRecord {

    /*
        An update (#418). undefined when no request was sent: the run never reached the org, and
        leaves nothing. A set-back (all-or-none) leaves no updated record, unless a record could
        not be set back, which is an interrupted run.
    */
    static readUpdateOutcome(sendResult: IAdapterUpdateSendResult, isAllOrNone: boolean): IAdapterRunOutcome | undefined {

        if ( !sendResult.isAnyRequestSent ) {
            return undefined;
        }

        const notSetBackRecordCount = sendResult.putBack?.failedRecordCount ?? 0;

        return {
            outcome: sendResult.outcome,
            isRolledBack: sendResult.putBack !== undefined,
            isAllOrNone: isAllOrNone,
            savedRecordCount: sendResult.putBack ? notSetBackRecordCount : sendResult.updatedRecordCount,
            failedRecordCount: sendResult.failedRecordCount,
            isInterrupted: notSetBackRecordCount > 0
        };

    }

    /*
        An insert of new records (#725), or of a chain of objects (#751): each object's results as
        the run left them. undefined when no request was sent. A run that did not complete deletes
        what it inserted, so a record it still holds then is one it could not delete.
    */
    static readInsertOutcome(resultsOfRun: readonly INewRecordInsertResults[]): IAdapterRunOutcome | undefined {

        const sentResults = resultsOfRun.filter(results => results.requests.length > 0);

        if ( sentResults.length === 0 ) {
            return undefined;
        }

        const isCompleted = resultsOfRun.every(results => results.outcome === 'completed');
        const savedRecordCount = sentResults.reduce((total, results) => total + results.insertedRecordIds.length, 0);

        return {
            outcome: isCompleted ? 'completed' : sentResults.some(results => results.outcome === 'cancelled') ? 'cancelled' : 'stopped',
            isRolledBack: sentResults.some(results => results.rollback !== undefined),
            isAllOrNone: sentResults[0].allOrNone,
            savedRecordCount: savedRecordCount,
            failedRecordCount: sentResults.reduce((total, results) => total + results.failedRecordCount, 0),
            isInterrupted: !isCompleted && savedRecordCount > 0
        };

    }

    // NOTHING THE RUN WROTE IS IN THE ORG NOW: ITS DATA SET IS AN ENTRY WITH NO RECORDS
    static isNothingLanded(runOutcome: IAdapterRunOutcome): boolean {
        return runOutcome.savedRecordCount === 0 || runOutcome.isRolledBack || runOutcome.outcome !== 'completed';
    }

    // A RUN'S FILES IN THE TREE FOLDER'S RunArtifacts, BY NAME, AS datasetSource.json RECORDS THEM
    static toRunFiles(kind: DatasetSourceAdapterRunFileKind, filePaths: readonly (string | undefined)[]): IDatasetSourceAdapterRunFile[] {
        return filePaths
            .filter((filePath): filePath is string => filePath !== undefined)
            .map(filePath => ({ kind: kind, fileName: path.basename(filePath) }));
    }

    /*
        Writes the run's summary into the data set the run wrote. false when there is no data set,
        or the summary could not be written: the run has ended by now, and its row then says its
        outcome was not recorded.
    */
    static writeSummary(adaptedRun: RecipeCockpitAdaptedRunWrite | undefined,
                        runOutcome: IAdapterRunOutcome,
                        adapterStep: InsertAttemptAdapterStep,
                        org: IAdapterRunOrg,
                        startedAt: Date,
                        finishedAt: Date): boolean {

        if ( !adaptedRun || !adaptedRun.isWritten ) {
            return false;
        }

        return DatasetInsertAttemptService.writeAttemptSummary(adaptedRun.datasetFolderPath, {
            ...DatasetInsertAttemptService.buildSummary(runOutcome.outcome, runOutcome.isRolledBack, runOutcome.isAllOrNone, runOutcome.savedRecordCount, runOutcome.failedRecordCount,
                                                        org.username, org.alias, startedAt, finishedAt, runOutcome.isInterrupted),
            adapterStep: adapterStep
        });

    }

}
