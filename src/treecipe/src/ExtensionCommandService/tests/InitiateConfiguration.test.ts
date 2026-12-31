import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    workspace: {
        workspaceFolders: undefined,
        getConfiguration: jest.fn()
    },
    Uri: { file: (filePath: string) => ({ fsPath: filePath }) },
    window: {
        createQuickPick: jest.fn(),
        showQuickPick: jest.fn(),
        showOpenDialog: jest.fn(),
        showErrorMessage: jest.fn(),
        showWarningMessage: jest.fn(),
        showInformationMessage: jest.fn(),
        createOutputChannel: jest.fn(),
        withProgress: jest.fn()
    },
    commands: { executeCommand: jest.fn() },
    ProgressLocation: { Notification: 15, Window: 10 },
    ConfigurationTarget: { Workspace: 2 },
    QuickPickItemKind: { Separator: -1, Default: 0 },
    ThemeIcon: jest.fn().mockImplementation((iconName: string) => ({ id: iconName }))
}), { virtual: true });

import { ExtensionCommandService } from '../ExtensionCommandService';
import { ConfigurationService } from '../../ConfigurationService/ConfigurationService';
import { RecipeYamlScalar } from '../../RecipeYamlScalar/RecipeYamlScalar';

/*
    Pins what a user sees around treecipe.config.json at the vscode API, with no service spied on,
    so a move of code between ConfigurationService, VSCodeWorkspaceService and the command (#575)
    can show the prompts, their order, the file written and the notices did not change.
*/

const OBJECTS_DIRECTORY_LABEL = './force-app/main/default/objects/';
// THE OBJECTS PICKER OPENS WHILE IT SCANS, SO THIS IS WHAT IT SAYS WHEN IT APPEARS (#676)
const OBJECTS_DIRECTORY_PROMPT = 'Scanning directories… press Esc to cancel';
const FAKER_SERVICE_PROMPT = 'Select Data Faker Service';
const HOME_LOCATION_PROMPT = 'Where does the Treecipe home (the treecipe/ folder) go?';
const WORKSPACE_ROOT_HOME = 'Workspace root';
const CHOSEN_DIRECTORY_HOME = 'Choose a directory…';
const FOLDER_DIALOG_PROMPT = 'Directory the Treecipe home goes in';
const MISSING_CONFIGURATION_MESSAGE = 'Expected treecipe and config file missing';
const RUN_INITIATION_SETUP_BUTTON = 'Run Treecipe Initiation Setup';
const REPORT_ISSUE_BUTTON = 'Report Issue to GitHub with Stack Trace';

describe('treecipe.config.json prompts and notices, at the vscode API (#575)', () => {

    let workspaceRoot: string;
    let promptsInOrder: string[];
    let storedConfigurationPath: string | undefined;
    const updateSettingMock = jest.fn();

    // ACCEPTS THE ITEM LABELLED acceptLabel ONCE IT IS OFFERED, ON A LATER TURN AS A PERSON WOULD; undefined DISMISSES THE PICKER WHEN THE SCAN ENDS
    function answerObjectsDirectoryQuickPick(acceptLabel: string | undefined) {

        (vscode.window.createQuickPick as jest.Mock).mockImplementation(() => {

            const acceptHandlers: (() => void)[] = [];
            const hideHandlers: (() => void)[] = [];
            let offeredItems: vscode.QuickPickItem[] = [];
            let isBusy = false;
            let isAnswered = false;

            const fakeQuickPick: Record<string, unknown> = {
                selectedItems: [],
                activeItems: [],
                show: jest.fn(() => promptsInOrder.push(String(fakeQuickPick.placeholder))),
                dispose: jest.fn(),
                hide: jest.fn(() => hideHandlers.forEach(hideHandler => hideHandler())),
                onDidAccept: jest.fn((acceptHandler: () => void) => acceptHandlers.push(acceptHandler)),
                onDidHide: jest.fn((hideHandler: () => void) => hideHandlers.push(hideHandler))
            };

            Object.defineProperty(fakeQuickPick, 'items', {
                get: () => offeredItems,
                set: (updatedItems: vscode.QuickPickItem[]) => {
                    offeredItems = updatedItems;
                    const acceptedItem = updatedItems.find(offeredItem => offeredItem.label === acceptLabel);
                    if ( acceptedItem && !isAnswered ) {
                        isAnswered = true;
                        setImmediate(() => {
                            fakeQuickPick.selectedItems = [acceptedItem];
                            acceptHandlers.forEach(acceptHandler => acceptHandler());
                        });
                    }
                }
            });

            Object.defineProperty(fakeQuickPick, 'busy', {
                get: () => isBusy,
                set: (busyValue: boolean) => {
                    const hasScanEnded = isBusy && !busyValue;
                    isBusy = busyValue;
                    if ( hasScanEnded && !isAnswered ) {
                        isAnswered = true;
                        setImmediate(() => (fakeQuickPick.hide as () => void)());
                    }
                }
            });

            return fakeQuickPick;

        });

    }

    // EACH LIST IS ANSWERED BY ITS PLACEHOLDER, SO THE ORDER THE COMMAND ASKS IN IS ITS OWN
    let quickPickAnswerByPrompt: Record<string, string | undefined>;

    function answerFakerServiceQuickPick(fakerServiceLabel: string | undefined) {
        quickPickAnswerByPrompt[FAKER_SERVICE_PROMPT] = fakerServiceLabel;
    }

    // undefined DISMISSES THE QUESTION; A DIRECTORY PATH IS WHAT THE FOLDER DIALOG RETURNS, undefined CANCELS IT
    function answerHomeLocation(homeLocationLabel: string | undefined, chosenDirectoryPath?: string) {

        quickPickAnswerByPrompt[HOME_LOCATION_PROMPT] = homeLocationLabel;
        (vscode.window.showOpenDialog as jest.Mock).mockImplementation(async (dialogOptions: vscode.OpenDialogOptions) => {
            promptsInOrder.push(String(dialogOptions.title));
            return chosenDirectoryPath === undefined ? undefined : [{ fsPath: chosenDirectoryPath }];
        });

    }

    function readFakerServiceQuickPickItems(): vscode.QuickPickItem[] {
        return (vscode.window.showQuickPick as jest.Mock).mock.calls.find(([, options]) => options.placeHolder === FAKER_SERVICE_PROMPT)[0];
    }

    function listFilesInWorkspace(): string[] {
        return (fs.readdirSync(workspaceRoot, { recursive: true, withFileTypes: true }) as fs.Dirent[])
            .filter(entry => !entry.isDirectory())
            .map(entry => path.relative(workspaceRoot, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
            .sort();
    }

    function listWorkspaceEntries(): string[] {
        return fs.readdirSync(workspaceRoot).sort();
    }

    beforeEach(() => {

        workspaceRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-initiate-configuration-')));
        fs.mkdirSync(path.join(workspaceRoot, 'force-app', 'main', 'default', 'objects'), { recursive: true });

        promptsInOrder = [];
        storedConfigurationPath = undefined;
        updateSettingMock.mockReset().mockResolvedValue(undefined);

        (vscode.workspace as { workspaceFolders: unknown }).workspaceFolders = [{ uri: { fsPath: workspaceRoot } }];
        (vscode.workspace.getConfiguration as jest.Mock).mockReturnValue({
            get: jest.fn(),
            update: updateSettingMock,
            inspect: jest.fn(() => ({ workspaceValue: storedConfigurationPath }))
        });
        // jest.fn()s FROM THE vscode MOCK FACTORY ARE NOT SPIES, SO restoreMocks LEAVES THEIR CALLS IN PLACE
        quickPickAnswerByPrompt = { [HOME_LOCATION_PROMPT]: WORKSPACE_ROOT_HOME };
        (vscode.window.showQuickPick as jest.Mock).mockReset().mockImplementation(async (items: vscode.QuickPickItem[], options: vscode.QuickPickOptions) => {
            promptsInOrder.push(options.placeHolder);
            return items.find(item => item.label === quickPickAnswerByPrompt[options.placeHolder]);
        });
        (vscode.window.showOpenDialog as jest.Mock).mockReset();
        (vscode.window.showWarningMessage as jest.Mock).mockReset();
        (vscode.window.showInformationMessage as jest.Mock).mockReset().mockResolvedValue(undefined);
        (vscode.window.showErrorMessage as jest.Mock).mockReset().mockResolvedValue(undefined);

    });

    afterEach(() => {
        fs.rmSync(workspaceRoot, { recursive: true, force: true });
    });

    describe('Initiate Configuration File', () => {

        test('asks where the home goes, then for the objects directory, then the faker implementation, and with the workspace root writes the file it always wrote', async () => {

            answerObjectsDirectoryQuickPick(OBJECTS_DIRECTORY_LABEL);
            answerFakerServiceQuickPick('faker-js');

            const configurationFilePath = await new ExtensionCommandService().initiateTreecipeConfigurationSetup();

            expect(promptsInOrder).toEqual([HOME_LOCATION_PROMPT, OBJECTS_DIRECTORY_PROMPT, FAKER_SERVICE_PROMPT]);
            expect(vscode.window.showOpenDialog).not.toHaveBeenCalled();

            expect(path.normalize(configurationFilePath)).toBe(path.join(workspaceRoot, 'treecipe', 'treecipe.config.json'));
            expect(fs.readFileSync(configurationFilePath, 'utf8')).toBe(
                '{\n'
                + '    "salesforceObjectsPath": "./force-app/main/default/objects/",\n'
                + '    "dataFakerService": "faker-js"\n'
                + '}'
            );

            expect(updateSettingMock).toHaveBeenCalledWith('selectedFakerService', 'faker-js', vscode.ConfigurationTarget.Workspace);
            expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();

        });

        test('offers both faker implementations, snowfakery first', async () => {

            answerObjectsDirectoryQuickPick(OBJECTS_DIRECTORY_LABEL);
            answerFakerServiceQuickPick('snowfakery');

            const configurationFilePath = await new ExtensionCommandService().initiateTreecipeConfigurationSetup();

            const offeredFakerServices = readFakerServiceQuickPickItems().map((item: vscode.QuickPickItem) => item.label);
            expect(offeredFakerServices).toEqual(['snowfakery', 'faker-js']);
            expect(JSON.parse(fs.readFileSync(configurationFilePath, 'utf8')).dataFakerService).toBe('snowfakery');

        });

        test('a dismissed objects directory picker asks nothing more and writes nothing', async () => {

            answerObjectsDirectoryQuickPick(undefined);
            answerFakerServiceQuickPick('faker-js');

            await expect(new ExtensionCommandService().initiateTreecipeConfigurationSetup()).resolves.toBeUndefined();

            expect(promptsInOrder).toEqual([HOME_LOCATION_PROMPT, OBJECTS_DIRECTORY_PROMPT]);
            expect(listWorkspaceEntries()).toEqual(['force-app']);
            expect(updateSettingMock).not.toHaveBeenCalledWith('selectedFakerService', expect.anything(), expect.anything());

        });

        test('a dismissed faker implementation picker writes nothing', async () => {

            answerObjectsDirectoryQuickPick(OBJECTS_DIRECTORY_LABEL);
            answerFakerServiceQuickPick(undefined);

            await expect(new ExtensionCommandService().initiateTreecipeConfigurationSetup()).resolves.toBeUndefined();

            expect(promptsInOrder).toEqual([HOME_LOCATION_PROMPT, OBJECTS_DIRECTORY_PROMPT, FAKER_SERVICE_PROMPT]);
            expect(listWorkspaceEntries()).toEqual(['force-app']);
            expect(updateSettingMock).not.toHaveBeenCalledWith('selectedFakerService', expect.anything(), expect.anything());

        });

    });

    describe('Initiate Configuration File, a home in a chosen directory (#851)', () => {

        const SALES_OBJECTS_LABEL = './domains/sales/main/default/objects/';
        const SERVICE_OBJECTS_LABEL = './domains/service/main/default/objects/';
        let salesDirectoryPath: string;
        let serviceDirectoryPath: string;

        beforeEach(() => {
            salesDirectoryPath = path.join(workspaceRoot, 'domains', 'sales');
            serviceDirectoryPath = path.join(workspaceRoot, 'domains', 'service');
            fs.mkdirSync(path.join(salesDirectoryPath, 'main', 'default', 'objects'), { recursive: true });
            fs.mkdirSync(path.join(serviceDirectoryPath, 'main', 'default', 'objects'), { recursive: true });
        });

        const initiateInDirectory = (chosenDirectoryPath: string | undefined, objectsDirectoryLabel = SALES_OBJECTS_LABEL) => {
            answerHomeLocation(CHOSEN_DIRECTORY_HOME, chosenDirectoryPath);
            answerObjectsDirectoryQuickPick(objectsDirectoryLabel);
            answerFakerServiceQuickPick('faker-js');
            return new ExtensionCommandService().initiateTreecipeConfigurationSetup();
        };

        const readWarnings = (): string[] => (vscode.window.showWarningMessage as jest.Mock).mock.calls.map(([warningMessage]) => warningMessage);

        test('offers the workspace root first, then a directory to choose', async () => {

            await initiateInDirectory(salesDirectoryPath);

            const [homeLocationItems, homeLocationOptions] = (vscode.window.showQuickPick as jest.Mock).mock.calls[0];
            expect(homeLocationOptions.placeHolder).toBe(HOME_LOCATION_PROMPT);
            expect(homeLocationItems.map((item: vscode.QuickPickItem) => item.label)).toEqual([WORKSPACE_ROOT_HOME, CHOSEN_DIRECTORY_HOME]);
            expect((vscode.window.showOpenDialog as jest.Mock).mock.calls[0][0]).toMatchObject({
                canSelectFolders: true, canSelectFiles: false, canSelectMany: false, defaultUri: { fsPath: workspaceRoot }
            });

        });

        test('choosing domains/sales writes domains/sales/treecipe/treecipe.config.json with a workspace-relative objects path, and no home at the root', async () => {

            const configurationFilePath = await initiateInDirectory(salesDirectoryPath);

            expect(promptsInOrder).toEqual([HOME_LOCATION_PROMPT, FOLDER_DIALOG_PROMPT, OBJECTS_DIRECTORY_PROMPT, FAKER_SERVICE_PROMPT]);
            expect(path.normalize(configurationFilePath)).toBe(path.join(salesDirectoryPath, 'treecipe', 'treecipe.config.json'));
            expect(fs.readFileSync(configurationFilePath, 'utf8')).toBe(
                '{\n'
                + '    "salesforceObjectsPath": "./domains/sales/main/default/objects/",\n'
                + '    "dataFakerService": "faker-js"\n'
                + '}'
            );
            expect(listFilesInWorkspace()).toEqual(['domains/sales/treecipe/treecipe.config.json']);
            expect(vscode.window.showInformationMessage).toHaveBeenCalledWith(
                'Created "domains/sales/treecipe/treecipe.config.json".', expect.anything(), expect.anything()
            );

        });

        test('the home it writes is one resolveTreecipeHomes finds, with its objects directory', async () => {

            await initiateInDirectory(salesDirectoryPath);

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeResolution.skippedConfigurations).toEqual([]);
            expect(homeResolution.homes.map(home => [home.workspaceRelativeFolderPath, home.objectsDirectoryPath && path.normalize(home.objectsDirectoryPath)])).toEqual([
                ['domains/sales/treecipe', path.join(salesDirectoryPath, 'main', 'default', 'objects')]
            ]);

        });

        test('running it again for a second domain adds a second home and leaves the first byte-identical', async () => {

            const salesConfigurationFilePath = await initiateInDirectory(salesDirectoryPath);
            const salesConfigurationBefore = fs.readFileSync(salesConfigurationFilePath);
            const salesModifiedBefore = fs.statSync(salesConfigurationFilePath).mtimeMs;

            await initiateInDirectory(serviceDirectoryPath, SERVICE_OBJECTS_LABEL);

            expect(listFilesInWorkspace()).toEqual(['domains/sales/treecipe/treecipe.config.json', 'domains/service/treecipe/treecipe.config.json']);
            expect(fs.readFileSync(salesConfigurationFilePath).equals(salesConfigurationBefore)).toBe(true);
            expect(fs.statSync(salesConfigurationFilePath).mtimeMs).toBe(salesModifiedBefore);
            expect(JSON.parse(fs.readFileSync(path.join(serviceDirectoryPath, 'treecipe', 'treecipe.config.json'), 'utf8')).salesforceObjectsPath).toBe(SERVICE_OBJECTS_LABEL);

        });

        test('a directory that already holds a home is not overwritten: one warning names the file and what to do, and nothing more is asked', async () => {

            const existingConfigurationFilePath = path.join(salesDirectoryPath, 'treecipe', 'treecipe.config.json');
            fs.mkdirSync(path.dirname(existingConfigurationFilePath));
            fs.writeFileSync(existingConfigurationFilePath, '{ "salesforceObjectsPath": "./kept/", "customRelationshipMappings": {} }');

            await expect(initiateInDirectory(salesDirectoryPath)).resolves.toBeUndefined();

            expect(promptsInOrder).toEqual([HOME_LOCATION_PROMPT, FOLDER_DIALOG_PROMPT]);
            expect(readWarnings()).toEqual([
                '"domains/sales/treecipe/treecipe.config.json" already exists and was not changed. Edit that file, or delete it and run "Initiate Configuration File" again.'
            ]);
            expect(fs.readFileSync(existingConfigurationFilePath, 'utf8')).toBe('{ "salesforceObjectsPath": "./kept/", "customRelationshipMappings": {} }');
            expect(vscode.window.showInformationMessage).not.toHaveBeenCalled();
            expect(updateSettingMock).not.toHaveBeenCalledWith('selectedFakerService', expect.anything(), expect.anything());

        });

        test('a chosen directory outside the workspace is refused before anything is asked or written, there or here', async () => {

            const outsideDirectoryPath = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-outside-workspace-')));

            try {

                await expect(initiateInDirectory(outsideDirectoryPath)).resolves.toBeUndefined();

                expect(promptsInOrder).toEqual([HOME_LOCATION_PROMPT, FOLDER_DIALOG_PROMPT]);
                expect(readWarnings()).toEqual([
                    RecipeYamlScalar.escapeForNotification(`"${outsideDirectoryPath}" is outside this workspace, so no Treecipe home was created there. Choose a directory inside "${workspaceRoot}".`)
                ]);
                expect(fs.readdirSync(outsideDirectoryPath)).toEqual([]);
                expect(listFilesInWorkspace()).toEqual([]);

            } finally {
                fs.rmSync(outsideDirectoryPath, { recursive: true, force: true });
            }

        });

        test('a home that appears in the chosen directory while the other questions are open is not written over or beside', async () => {

            answerHomeLocation(CHOSEN_DIRECTORY_HOME, salesDirectoryPath);
            answerObjectsDirectoryQuickPick(SALES_OBJECTS_LABEL);
            quickPickAnswerByPrompt[FAKER_SERVICE_PROMPT] = 'faker-js';
            const existingConfigurationFilePath = path.join(salesDirectoryPath, 'treecipe', 'treecipe.config.json');
            const answerQuickPick = (vscode.window.showQuickPick as jest.Mock).getMockImplementation();
            (vscode.window.showQuickPick as jest.Mock).mockImplementation(async (items: vscode.QuickPickItem[], options: vscode.QuickPickOptions) => {
                if ( options.placeHolder === FAKER_SERVICE_PROMPT ) {
                    fs.mkdirSync(path.dirname(existingConfigurationFilePath));
                    fs.writeFileSync(existingConfigurationFilePath, '{ "writtenBy": "someone else" }');
                }
                return answerQuickPick(items, options);
            });

            await expect(new ExtensionCommandService().initiateTreecipeConfigurationSetup()).resolves.toBeUndefined();

            expect(fs.readFileSync(existingConfigurationFilePath, 'utf8')).toBe('{ "writtenBy": "someone else" }');
            expect(readWarnings()).toEqual([
                '"domains/sales/treecipe/treecipe.config.json" already exists and was not changed. Edit that file, or delete it and run "Initiate Configuration File" again.'
            ]);

        });

        test('with no folder open, one warning says to open one, and nothing is asked', async () => {

            (vscode.workspace as { workspaceFolders: unknown }).workspaceFolders = undefined;

            await expect(new ExtensionCommandService().initiateTreecipeConfigurationSetup()).resolves.toBeUndefined();

            expect(promptsInOrder).toEqual([]);
            expect(readWarnings()).toEqual(['"Initiate Configuration File" needs a folder open in VS Code. Open your project folder and run it again.']);

        });

        test('the workspace root chosen in the folder dialog is the workspace root home, written as the default writes it', async () => {

            const configurationFilePath = await initiateInDirectory(workspaceRoot, OBJECTS_DIRECTORY_LABEL);

            expect(path.normalize(configurationFilePath)).toBe(path.join(workspaceRoot, 'treecipe', 'treecipe.config.json'));
            expect(readWarnings()).toEqual([]);

        });

        test.each([
            ['the question is dismissed', undefined, [HOME_LOCATION_PROMPT]],
            ['the folder dialog is cancelled', CHOSEN_DIRECTORY_HOME, [HOME_LOCATION_PROMPT, FOLDER_DIALOG_PROMPT]]
        ])('when %s, nothing more is asked and nothing is written', async (_description, homeLocationLabel, expectedPrompts) => {

            answerHomeLocation(homeLocationLabel, undefined);
            answerObjectsDirectoryQuickPick(SALES_OBJECTS_LABEL);
            answerFakerServiceQuickPick('faker-js');

            await expect(new ExtensionCommandService().initiateTreecipeConfigurationSetup()).resolves.toBeUndefined();

            expect(promptsInOrder).toEqual(expectedPrompts);
            expect(listFilesInWorkspace()).toEqual([]);
            expect(readWarnings()).toEqual([]);

        });

    });

    describe('the workspace root home is written as it was before the command asked where (#851)', () => {

        test('an existing root treecipe.config.json is replaced, as it always was', async () => {

            fs.mkdirSync(path.join(workspaceRoot, 'treecipe'));
            fs.writeFileSync(path.join(workspaceRoot, 'treecipe', 'treecipe.config.json'), '{ "salesforceObjectsPath": "./old/" }');
            answerObjectsDirectoryQuickPick(OBJECTS_DIRECTORY_LABEL);
            answerFakerServiceQuickPick('faker-js');

            const configurationFilePath = await new ExtensionCommandService().initiateTreecipeConfigurationSetup();

            expect(JSON.parse(fs.readFileSync(configurationFilePath, 'utf8')).salesforceObjectsPath).toBe(OBJECTS_DIRECTORY_LABEL);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

    });

    describe('a command run without a usable treecipe.config.json', () => {

        test('a missing config is one error notification offering Run Treecipe Initiation Setup', async () => {

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls).toEqual([
                [MISSING_CONFIGURATION_MESSAGE, RUN_INITIATION_SETUP_BUTTON, REPORT_ISSUE_BUTTON]
            ]);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        test('a treecipeConfigurationPath setting naming a file that is gone, with no default config, says so in the same notification', async () => {

            storedConfigurationPath = path.join(workspaceRoot, 'moved', 'treecipe.config.json');

            await new ExtensionCommandService().generateRecipeFromConfigurationDetail();

            const escapedStoredConfigurationPath = RecipeYamlScalar.escapeForNotification(storedConfigurationPath);
            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls).toEqual([
                [
                    `${MISSING_CONFIGURATION_MESSAGE}. The "salesforce-data-treecipe.treecipeConfigurationPath" setting names "${escapedStoredConfigurationPath}", which does not exist.`,
                    RUN_INITIATION_SETUP_BUTTON,
                    REPORT_ISSUE_BUTTON
                ]
            ]);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        test('a stale setting beside a default config that exists is one warning, and the setting is rewritten to the default', () => {

            storedConfigurationPath = path.join(workspaceRoot, 'renamed', 'treecipe.config.json');
            const defaultConfigurationPath = path.join(workspaceRoot, 'treecipe', 'treecipe.config.json');
            fs.mkdirSync(path.dirname(defaultConfigurationPath));
            fs.writeFileSync(defaultConfigurationPath, '{ "salesforceObjectsPath": "./force-app/main/default/objects/", "dataFakerService": "faker-js" }');

            expect(ConfigurationService.getObjectsPathFromTreecipeJSONConfiguration()).toBe('./force-app/main/default/objects/');
            expect(ConfigurationService.getObjectsPathFromTreecipeJSONConfiguration()).toBe('./force-app/main/default/objects/');

            const escapedStoredConfigurationPath = RecipeYamlScalar.escapeForNotification(storedConfigurationPath);
            const escapedDefaultConfigurationPath = RecipeYamlScalar.escapeForNotification(defaultConfigurationPath);
            expect((vscode.window.showWarningMessage as jest.Mock).mock.calls).toEqual([
                [`The "salesforce-data-treecipe.treecipeConfigurationPath" setting names "${escapedStoredConfigurationPath}", which does not exist. Using "${escapedDefaultConfigurationPath}" instead and updating this workspace's setting.`]
            ]);
            expect(updateSettingMock.mock.calls).toEqual([
                ['treecipeConfigurationPath', defaultConfigurationPath, vscode.ConfigurationTarget.Workspace]
            ]);
            expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();

        });

    });

});
