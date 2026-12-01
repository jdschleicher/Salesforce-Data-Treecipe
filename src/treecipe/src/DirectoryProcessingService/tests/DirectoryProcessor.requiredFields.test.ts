import * as path from 'path';

jest.mock('vscode', () => {
    const realFs = jest.requireActual('fs');
    const realPath = jest.requireActual('path');
    const toUri = (fsPath: string) => ({ fsPath: fsPath, path: fsPath });
    return {
        workspace: {
            workspaceFolders: undefined,
            fs: {
                readDirectory: async (directoryUri: { fsPath: string }) => {
                    try {
                        return realFs.readdirSync(directoryUri.fsPath, { withFileTypes: true })
                            .map((entry: { name: string; isDirectory: () => boolean }) => [entry.name, entry.isDirectory() ? 2 : 1])
                            .sort(([first]: [string], [second]: [string]) => ( first < second ? -1 : ( first > second ? 1 : 0 ) ));
                    } catch {
                        return [];
                    }
                },
                readFile: async (fileUri: { fsPath: string }) => realFs.readFileSync(fileUri.fsPath)
            }
        },
        Uri: {
            file: toUri,
            joinPath: (baseUri: { fsPath: string }, ...segments: string[]) => toUri(realPath.join(baseUri.fsPath, ...segments))
        },
        window: { showWarningMessage: jest.fn(), showInformationMessage: jest.fn(), showErrorMessage: jest.fn() },
        FileType: { Directory: 2, File: 1, SymbolicLink: 64 },
        ThemeIcon: jest.fn()
    };
}, { virtual: true });

import * as vscode from 'vscode';
import { ConfigurationService } from '../../ConfigurationService/ConfigurationService';
import { RecipeFakerServiceFactory } from '../../FakerRecipeProcessor/RecipeFakerServiceFactory';
import { DirectoryProcessor } from '../DirectoryProcessor';
import { FakerJSRecipeFakerService } from '../../RecipeFakerService.ts/FakerJSRecipeFakerService/FakerJSRecipeFakerService';
import { ObjectInfoWrapper } from '../../ObjectInfoWrapper/ObjectInfoWrapper';

/*
    #745: a field its own XML makes required (<required>true</required>, or MasterDetail) records
    requiredBy "field". Nothing else is recorded -- "standard" is the Recipe Cockpit's to add -- so
    every other field serializes into the objects wrapper as it did before.
*/

const REQUIRED_OBJECTS_PATH = path.join(__dirname, 'mocks', 'RequiredFieldsSalesforceMetadataDirectory', 'objects');

describe('required fields (#745)', () => {

    let objectInfoWrapper: ObjectInfoWrapper;

    beforeAll(async () => {
        jest.spyOn(RecipeFakerServiceFactory, 'getFakerImplementationByExtensionConfigSelection').mockImplementation(() => new FakerJSRecipeFakerService());
        jest.spyOn(ConfigurationService, 'getCustomRelationshipMappings').mockReturnValue({});
        jest.spyOn(ConfigurationService, 'getCustomCompoundAddressFields').mockReturnValue([]);
        objectInfoWrapper = await new DirectoryProcessor().processAllObjectsAndRelationships(vscode.Uri.file(REQUIRED_OBJECTS_PATH));
    });

    const fieldInfoOf = (objectApiName: string, fieldApiName: string) =>
        objectInfoWrapper.ObjectToObjectInfoMap[objectApiName].Fields.find(fieldInfo => fieldInfo.fieldName === fieldApiName);

    test.each([
        ['Widget__c', 'Serial__c', 'field'],
        ['Widget__c', 'Gadget__c', 'field'],
        ['Account', 'Site', 'field']
    ])('%s.%s is required by "%s"', (objectApiName, fieldApiName, expectedRequiredBy) => {

        expect(fieldInfoOf(objectApiName, fieldApiName).requiredBy).toBe(expectedRequiredBy);

    });

    test('a standard field Salesforce requires records nothing, even with a field file: the cockpit adds "standard"', () => {

        expect(objectInfoWrapper.ObjectToObjectInfoMap.Contract.Fields.find(fieldInfo => fieldInfo.fieldName === 'AccountId')).not.toHaveProperty('requiredBy');

    });

    test.each([
        ['Widget__c', 'Notes__c'],
        ['Widget__c', 'Code__c'],
        ['Widget__c', 'Answer_Yes__c'],
        ['Widget__c', 'Blank_Required__c'],
        ['Widget__c', 'Twice_Required__c'],
        ['Gadget__c', 'Label__c']
    ])('%s.%s is not required and carries no requiredBy key', (objectApiName, fieldApiName) => {

        expect(fieldInfoOf(objectApiName, fieldApiName)).not.toHaveProperty('requiredBy');
        expect(JSON.stringify(fieldInfoOf(objectApiName, fieldApiName))).not.toContain('requiredBy');

    });

});
