
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';

import * as fs from 'fs';
import path = require('path');
import * as vscode from 'vscode';
import { SfdxProjectService } from '../SfdxProjectService/SfdxProjectService';
import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import { MissingTreecipeConfigurationError } from '../ErrorHandlingService/MissingTreecipeConfigurationError';

export interface ExtensionConfig {
    selectedFakerService?: string;
    treecipeConfigurationPath?: string;
    useSnowfakeryAsDefault: boolean;
    recipeCockpitEnabled?: boolean;
    showRecipeCockpitStatusBarItem?: boolean;
    metadataDeployMethod?: string;
    metadataRetrieveMethod?: string;
}

export interface TreecipeConfigDetail {
    salesforceObjectsPath: string;
    dataFakerService: string;
    customRelationshipMappings?: Record<string, string>;
    customCompoundAddressFields?: string[];
    recordTypeSelections?: Record<string, string[]>;
    recordTypesWhenSelectionSaved?: Record<string, string[]>;
}

export type StaleTreecipeConfigurationPathReason = 'outside-workspace' | 'not-found' | 'not-a-file';

export interface ITreecipeConfigurationPathResolution {
    configurationFilePath: string;
    staleStoredPath?: string;
    staleReason?: StaleTreecipeConfigurationPathReason;
}

/*
    A Treecipe home is a treecipe/ folder holding its own treecipe.config.json: the workspace root's,
    or one inside a domain directory (#849). Every path a home's recipes, data sets and run files are
    written to is built from it.
*/
export interface ITreecipeHome {
    // FORWARD SLASHES ON EVERY MACHINE: "treecipe", "domains/sales/treecipe"
    workspaceRelativeFolderPath: string;
    folderPath: string;
    configurationFilePath: string;
    // EXACTLY ONE OF THE TWO IS SET. THE PROBLEM IS RAW WORKSPACE TEXT: ESCAPE IT BEFORE A NOTIFICATION SHOWS IT
    objectsDirectoryPath?: string;
    objectsDirectoryProblem?: string;
}

export interface ISkippedTreecipeConfiguration {
    workspaceRelativeConfigurationFilePath: string;
    // RAW WORKSPACE TEXT, AS ABOVE
    reason: string;
}

export interface ITreecipeHomeResolution {
    homes: ITreecipeHome[];
    skippedConfigurations: ISkippedTreecipeConfiguration[];
}

export class ConfigurationService {
    
    private static configSection = 'salesforce-data-treecipe';

    private static readonly treecipeConfigurationPathKey = 'treecipeConfigurationPath';

    private static readonly replacedStaleTreecipeConfigurationPaths = new Set<string>();

    static getExtensionConfigValue<extensionKey extends keyof ExtensionConfig>(key: extensionKey): ExtensionConfig[extensionKey] {
        
        const vsCodeWorkspaceConfig = vscode.workspace.getConfiguration(this.configSection);
        return vsCodeWorkspaceConfig.get(key as string);
    
    }

    /*
        The workspace-folder or workspace value only. get() merges in the User value too, and a User
        value applies to every window -- so a path saved for one project would be read by all of them.
    */
    static getWorkspaceScopedExtensionConfigValue<extensionKey extends keyof ExtensionConfig>(key: extensionKey): ExtensionConfig[extensionKey] {

        const vsCodeWorkspaceConfig = vscode.workspace.getConfiguration(this.configSection);
        const inspectedValue = vsCodeWorkspaceConfig.inspect<ExtensionConfig[extensionKey]>(key as string);
        return inspectedValue?.workspaceFolderValue ?? inspectedValue?.workspaceValue;

    }

    /*
        Writes a setting at WORKSPACE scope, and answers whether it landed.

        update() returns a thenable that REJECTS -- VS Code refuses a workspace write in a window
        with no folder open, because there is no .vscode/settings.json to write into. Leaving that
        thenable unawaited made every failure an unhandled rejection: nothing was written, nothing
        was reported, and the caller carried on as though it had been. That is invisible for a
        setting nothing reads back, and it is the whole defect for one a user was asked to choose:
        the cockpit's preview opt-in was accepted, dropped, and asked for again next time.

        The boolean is what a caller acts on. The warning here names the setting and the reason for
        the callers that cannot -- a write buried in a path with nothing to say to the user.
    */
    static async setExtensionConfigValue<K extends keyof ExtensionConfig>( key: K, value: ExtensionConfig[K]): Promise<boolean> {

        const vsCodeWorkspaceConfig = vscode.workspace.getConfiguration(this.configSection);

        try {

            await vsCodeWorkspaceConfig.update(key, value, vscode.ConfigurationTarget.Workspace);
            return true;

        } catch(error) {

            const failureReason = error instanceof Error ? error.message : String(error);
            VSCodeWorkspaceService.showWarningMessage(`"${this.configSection}.${String(key)}" could not be saved to this workspace's settings: ${failureReason}`);
            return false;

        }

    }

    static getObjectsPathFromTreecipeJSONConfiguration():string {

        const configurationDetail = this.getTreecipeConfigurationDetail();
        return configurationDetail.salesforceObjectsPath;

    }

    // THE OBJECTS DIRECTORY EVERY COMMAND WALKS, OR A THROW BEFORE ANY DIRECTORY IS READ
    static resolveObjectsDirectoryPath(workspaceRoot: string): string {

        return this.resolveConfiguredObjectsPath(this.getObjectsPathFromTreecipeJSONConfiguration(), workspaceRoot);

    }

    /*
        salesforceObjectsPath arrives with a cloned repository, so it is held to the workspace
        rather than trusted. An absolute path is refused even when it lands inside the workspace:
        the config writer only ever emits a relative one, and an absolute one names one machine.
        Backslashes are normalized first, as the config writer does, so a hand-written Windows
        path still resolves -- and so "C:\" cannot slip past the absolute check as a relative name.
    */
    static resolveConfiguredObjectsPath(configuredObjectsPath: unknown,
                                        workspaceRoot: string,
                                        configurationFileDisplayPath: string = this.getTreecipeConfigurationFileName()): string {

        const configuredValueText = JSON.stringify(configuredObjectsPath) ?? String(configuredObjectsPath);
        const refuse = (reason: string): never => {
            throw new Error(`"salesforceObjectsPath" in ${configurationFileDisplayPath} is ${configuredValueText}, which ${reason}. Set it to a path relative to the workspace folder, such as "./force-app/main/default/objects/", or re-run "Initiate Configuration File", and run the command again.`);
        };

        if ( typeof configuredObjectsPath !== 'string' || configuredObjectsPath.trim() === '' ) {
            return refuse('is not a path');
        }

        const forwardSlashObjectsPath = configuredObjectsPath.replace(/\\/g, '/');
        if ( path.posix.isAbsolute(forwardSlashObjectsPath) || path.win32.isAbsolute(forwardSlashObjectsPath) || /^[A-Za-z]:/.test(forwardSlashObjectsPath) ) {
            return refuse('is an absolute path');
        }

        const resolvedWorkspaceRoot = path.resolve(workspaceRoot);
        const resolvedObjectsPath = path.resolve(resolvedWorkspaceRoot, ...forwardSlashObjectsPath.split('/'));

        if ( !SfdxProjectService.isPathContainedInWorkspace(resolvedObjectsPath, resolvedWorkspaceRoot) ) {
            return refuse('is outside this workspace');
        }

        return resolvedObjectsPath;

    }

    /*
        Where globalValueSets/ is looked for: the objects directory's parent, by path.dirname, since
        the objects path is a native path and a "/" split finds no parent in a Windows one. An objects
        directory that IS the workspace root has its parent outside the workspace, so the root itself
        is used instead.
    */
    static resolveSalesforceMetadataParentPath(objectsDirectoryPath: string, workspaceRoot: string): string {

        const resolvedWorkspaceRoot = path.resolve(workspaceRoot);
        const parentDirectoryPath = path.dirname(objectsDirectoryPath);

        return SfdxProjectService.isPathContainedInWorkspace(parentDirectoryPath, resolvedWorkspaceRoot)
            ? parentDirectoryPath
            : resolvedWorkspaceRoot;

    }

    static getCustomRelationshipMappings(): Record<string, string> {

        const configurationDetail = this.getTreecipeConfigurationDetail();
        const customRelationshipMappings = configurationDetail?.customRelationshipMappings;
        if (!customRelationshipMappings || typeof customRelationshipMappings !== 'object') {
            return {};
        }

        return customRelationshipMappings;

    }

    /*
        A compound Address field whose XML carries no usable <type> tag parses as AUTO_GENERATED and
        cannot be detected from metadata alone, so this list lets a user name those fields explicitly.
        Malformed config degrades to no configured fields rather than throwing -- recipe generation
        for every other field in the workspace is worth more than reporting a hand edit here.
    */
    static getCustomCompoundAddressFields(): string[] {

        const configurationDetail = this.getTreecipeConfigurationDetail();
        const customCompoundAddressFields = configurationDetail?.customCompoundAddressFields;
        if (!Array.isArray(customCompoundAddressFields)) {
            return [];
        }

        return customCompoundAddressFields.filter((fieldApiName) => typeof fieldApiName === 'string');

    }

    static getTreecipeConfigurationDetail():any {
        
        const configurationPathResolution = this.resolveTreecipeConfigurationFilePath();
        const configurationPath = configurationPathResolution.configurationFilePath;
        let configurationJSON = null;
        if (fs.existsSync(configurationPath)) {
            configurationJSON = fs.readFileSync(configurationPath, 'utf-8');
        } else {
            const staleSettingNotice = configurationPathResolution.staleStoredPath
                ? this.buildStaleTreecipeConfigurationPathNotice(configurationPathResolution.staleStoredPath, configurationPathResolution.staleReason)
                : undefined;
            throw new MissingTreecipeConfigurationError(
                `Missing treecipe configuration setup at expected path of: ${ configurationPath } -- or unknown failure`,
                staleSettingNotice
            );
        }

        const configurationDetail = JSON.parse(configurationJSON);
        return configurationDetail;
    }

    static getTreecipeConfigurationFilePath(): string {

        return this.resolveTreecipeConfigurationFilePath().configurationFilePath;

    }

    /*
        The setting holds an ABSOLUTE path saved the first time the config was found, so moving or
        re-cloning the project, or a .vscode/settings.json committed from another machine, leaves it
        naming a file that is not there -- and every command then reported the config missing while
        treecipe/treecipe.config.json sat in the workspace (#171). A stored path is used only when it
        is inside this workspace and is a file; otherwise the workspace default is used.

        The setting is rewritten only when the default EXISTS. With neither present the setting is
        left alone and the caller reports the stale value, so the user can see where it looked.
    */
    static resolveTreecipeConfigurationFilePath(): ITreecipeConfigurationPathResolution {

        const storedConfigurationPath = this.getWorkspaceScopedExtensionConfigValue(this.treecipeConfigurationPathKey);
        const isStoredConfigurationPathSet = typeof storedConfigurationPath === 'string' && storedConfigurationPath.trim() !== '';

        const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();
        const defaultConfigurationPath = this.buildDefaultTreecipeConfigurationFilePath(workspaceRoot);

        if ( !isStoredConfigurationPathSet ) {
            /*
                This resolver is synchronous and returns the path whether or not the write lands.
                setExtensionConfigValue reports its own failure, so the void is what it means:
                the caller has nothing to do with the answer.
            */
            void this.setExtensionConfigValue(this.treecipeConfigurationPathKey, defaultConfigurationPath);
            return { configurationFilePath: defaultConfigurationPath };
        }

        const resolvedStoredConfigurationPath = workspaceRoot
            ? path.resolve(workspaceRoot, storedConfigurationPath)
            : storedConfigurationPath;
        const staleReason = this.getStaleTreecipeConfigurationPathReason(resolvedStoredConfigurationPath, workspaceRoot);

        if ( !staleReason ) {
            return { configurationFilePath: resolvedStoredConfigurationPath };
        }

        if ( fs.existsSync(defaultConfigurationPath) ) {
            this.replaceStaleTreecipeConfigurationPathOnce(storedConfigurationPath, staleReason, defaultConfigurationPath);
        }

        return {
            configurationFilePath: defaultConfigurationPath,
            staleStoredPath: storedConfigurationPath,
            staleReason
        };

    }

    static buildDefaultTreecipeConfigurationFilePath(workspaceRoot: string): string {

        const configurationFileName = this.getTreecipeConfigurationFileName();
        const configurationDirectory = this.getDefaultTreecipeConfigurationFolderName();
        const fullConfigurationDirectoryPath = `${workspaceRoot}/${configurationDirectory}`;
        return path.join(fullConfigurationDirectoryPath, configurationFileName);

    }

    // CONTAINMENT FIRST, SO A PATH OUTSIDE THE WORKSPACE IS NEVER STATTED AS A CANDIDATE, LET ALONE READ
    static getStaleTreecipeConfigurationPathReason(resolvedConfigurationPath: string, workspaceRoot: string): StaleTreecipeConfigurationPathReason | undefined {

        if ( !workspaceRoot
                || !SfdxProjectService.isPathContainedInWorkspace(
                        this.normalizeDriveLetterCase(resolvedConfigurationPath),
                        this.normalizeDriveLetterCase(path.resolve(workspaceRoot))) ) {
            return 'outside-workspace';
        }

        if ( !fs.existsSync(resolvedConfigurationPath) ) {
            return 'not-found';
        }

        if ( !fs.statSync(resolvedConfigurationPath).isFile() ) {
            return 'not-a-file';
        }

        return undefined;

    }

    static buildStaleTreecipeConfigurationPathNotice(staleConfigurationPath: string, staleReason: StaleTreecipeConfigurationPathReason): string {

        const staleReasonDescriptions: Record<StaleTreecipeConfigurationPathReason, string> = {
            'outside-workspace': 'is outside this workspace',
            'not-found': 'does not exist',
            'not-a-file': 'is not a file'
        };

        const escapedStaleConfigurationPath = RecipeYamlScalar.escapeForNotification(staleConfigurationPath);
        return `The "${this.configSection}.${this.treecipeConfigurationPathKey}" setting names "${escapedStaleConfigurationPath}", which ${staleReasonDescriptions[staleReason]}.`;

    }

    /*
        VS Code hands the workspace root over as uri.fsPath, whose drive letter is LOWER case, while a
        hand-written setting usually carries "C:". The containment check compares strings, so without
        this a config inside the workspace read as outside it and was replaced -- #171 again, for a
        valid custom path. Windows drive letters are case-insensitive; nothing else is touched.
    */
    static normalizeDriveLetterCase(filePath: string): string {

        return /^[A-Za-z]:/.test(filePath)
            ? filePath.charAt(0).toLowerCase() + filePath.slice(1)
            : filePath;

    }

    /*
        The rewrite AND the warning, once per stale value per session: one command reads the config
        several times, each read lands before the asynchronous rewrite does, and a rewrite that fails
        keeps the value stale -- setExtensionConfigValue warns on its own failure, so repeating the
        write would repeat that warning on every read.
    */
    private static replaceStaleTreecipeConfigurationPathOnce(staleConfigurationPath: string,
                                                              staleReason: StaleTreecipeConfigurationPathReason,
                                                              defaultConfigurationPath: string): void {

        if ( this.replacedStaleTreecipeConfigurationPaths.has(staleConfigurationPath) ) {
            return;
        }
        this.replacedStaleTreecipeConfigurationPaths.add(staleConfigurationPath);

        void this.setExtensionConfigValue(this.treecipeConfigurationPathKey, defaultConfigurationPath);

        const staleSettingNotice = this.buildStaleTreecipeConfigurationPathNotice(staleConfigurationPath, staleReason);
        const escapedDefaultConfigurationPath = RecipeYamlScalar.escapeForNotification(defaultConfigurationPath);
        VSCodeWorkspaceService.showWarningMessage(`${staleSettingNotice} Using "${escapedDefaultConfigurationPath}" instead and updating this workspace's setting.`);

    }

    // THE PATH WRITTEN, OR undefined WHEN EITHER PICK WAS DISMISSED AND NOTHING WAS WRITTEN
    static async createTreecipeJSONConfigurationFile(): Promise<string | undefined> {

        const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();
        if ( !workspaceRoot ) {
            VSCodeWorkspaceService.showWarningMessage('"Initiate Configuration File" needs a folder open in VS Code. Open your project folder and run it again.');
            return;
        }

        const homeDirectoryPath = await VSCodeWorkspaceService.promptForTreecipeHomeDirectory(workspaceRoot);
        if ( !homeDirectoryPath ) {
            return;
        }

        // THE WORKSPACE ROOT IS WRITTEN AS IT WAS BEFORE THE COMMAND ASKED WHERE (#851): NO RULE, AND AN EXISTING CONFIG IS REPLACED
        const isWorkspaceRootHome = path.resolve(homeDirectoryPath) === path.resolve(workspaceRoot);
        const isHomeDirectoryRefused = async (): Promise<boolean> => {
            const homeDirectoryRefusal = isWorkspaceRootHome ? undefined : await this.findTreecipeHomeDirectoryRefusal(homeDirectoryPath, workspaceRoot);
            if ( homeDirectoryRefusal ) {
                VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(homeDirectoryRefusal));
            }
            return homeDirectoryRefusal !== undefined;
        };

        // ASKED FIRST SO A REFUSAL COSTS NO OTHER ANSWER
        if ( await isHomeDirectoryRefused() ) {
            return;
        }

        const expectedObjectsPath = await VSCodeWorkspaceService.promptForObjectsPath(workspaceRoot);
        if (!expectedObjectsPath) {
            // IF NO SELECTION THE USER DIDN'T SELECT OR MOVED AWAY FROM SCREEN
            return;
        };

        let selectedDataFakerService = await VSCodeWorkspaceService.promptForFakerServiceImplementation();
        if (!selectedDataFakerService) {
            // NO SELECTION MADE
            return;
        };
        await ConfigurationService.setExtensionConfigValue('selectedFakerService', selectedDataFakerService);

        const configurationDetail = {
            // REPLACE ALL BACKSLASHES WITH FORWARD SLASHES IN PATH SO THERE IS CONSISTENT VALUE AND READ DIRECTORY WORKS AS EXPECTED
            salesforceObjectsPath: `${expectedObjectsPath.replace(/\\/g, "/")}`,
            dataFakerService: selectedDataFakerService
        };

        const treecipeBaseDirectory = this.getDefaultTreecipeConfigurationFolderName();
        const expectedTreecipeDirectoryPath = path.join(homeDirectoryPath, treecipeBaseDirectory);

        // ASKED AGAIN: THE TWO QUESTIONS SINCE THE FIRST CHECK ARE TIME IN WHICH THE DIRECTORY CAN CHANGE, AND wx GUARDS ONLY THE FILE
        if ( await isHomeDirectoryRefused() ) {
            return;
        }

        return this.createTreecipeConfigFile(configurationDetail, expectedTreecipeDirectoryPath, !isWorkspaceRootHome);

    }

    /*
        Why a chosen directory cannot hold a new Treecipe home (#851), or undefined when it can. The
        rules run in order and stop at the first one broken, so a later rule may assume the earlier
        ones hold. Most of them are places resolveTreecipeHomes does not look, or a way to hide a
        home it finds today: a home written there would break what another command reads. The
        reason is raw workspace text: escape it before a notification shows it.
    */
    static async findTreecipeHomeDirectoryRefusal(homeDirectoryPath: string, workspaceRoot: string): Promise<string | undefined> {

        const resolvedWorkspaceRoot = path.resolve(workspaceRoot);
        const resolvedHomeDirectoryPath = path.resolve(homeDirectoryPath);
        const homeFolderName = this.getDefaultTreecipeConfigurationFolderName();
        const configurationFileName = this.getTreecipeConfigurationFileName();

        const displayPathOf = (targetPath: string) => this.toWorkspaceRelativeForwardSlashPath(targetPath, resolvedWorkspaceRoot);
        const displayPath = displayPathOf(resolvedHomeDirectoryPath);
        const pathSegments = path.relative(resolvedWorkspaceRoot, resolvedHomeDirectoryPath).split(path.sep);
        // THE WORKSPACE ROOT'S CHILD FIRST, THE CHOSEN DIRECTORY LAST
        const directoryPathsDownToChosen = pathSegments.map((_pathSegment, segmentIndex) => path.join(resolvedWorkspaceRoot, ...pathSegments.slice(0, segmentIndex + 1)));
        const newHomeFolderPath = path.join(resolvedHomeDirectoryPath, homeFolderName);
        const newConfigurationFilePath = path.join(newHomeFolderPath, configurationFileName);

        // lstat, NEVER stat: A LINK IS LOOKED AT AS A LINK, THE WAY THE WALK LOOKS AT IT
        const lookAt = (candidatePath: string): fs.Stats | undefined => {
            try {
                return fs.lstatSync(candidatePath, { throwIfNoEntry: false });
            } catch {
                // ENOTDIR: A PATH BELOW A FILE IS NOT THERE EITHER
                return undefined;
            }
        };
        // WHAT CLOSES A treecipe FOLDER TO THE WALK: A CONFIG THAT IS A FILE, OR A LINK IT REPORTS AND DOES NOT DESCEND PAST
        const holdsConfiguration = (homeFolderPath: string) => {
            const configurationStats = lookAt(path.join(homeFolderPath, configurationFileName));
            return configurationStats?.isFile() === true || configurationStats?.isSymbolicLink() === true;
        };
        const findEnclosingHomePath = () => directoryPathsDownToChosen.find((directoryPath) => path.basename(directoryPath) === homeFolderName && holdsConfiguration(directoryPath));
        // ON A FILE SYSTEM THAT IGNORES CASE, "Treecipe" IS THE FOLDER THE CONFIG WOULD LAND IN, AND THE WALK MATCHES ONLY "treecipe"
        const findHomeFolderNameInAnotherCase = () => fs.readdirSync(resolvedHomeDirectoryPath)
            .find((entryName) => entryName !== homeFolderName && entryName.toLowerCase() === homeFolderName.toLowerCase());
        const findHomeBeneathNewHomeFolder = async () => {
            if ( !lookAt(newHomeFolderPath)?.isDirectory() ) {
                return undefined;
            }
            const homesBeneath = await this.resolveTreecipeHomes(newHomeFolderPath);
            return [ ...homesBeneath.homes.map((treecipeHome) => treecipeHome.folderPath),
                     ...homesBeneath.skippedConfigurations.map((skippedConfiguration) => path.dirname(path.join(newHomeFolderPath, skippedConfiguration.workspaceRelativeConfigurationFilePath))) ][0];
        };

        const homeDirectoryRules: { ruleName: string; findReason: () => string | undefined | Promise<string | undefined> }[] = [
            {
                ruleName: 'inside-the-workspace',
                findReason: () => SfdxProjectService.isPathContainedInWorkspace(resolvedHomeDirectoryPath, resolvedWorkspaceRoot)
                    ? undefined
                    : `"${resolvedHomeDirectoryPath}" is outside this workspace, so no Treecipe home was created there. Choose a directory inside "${resolvedWorkspaceRoot}".`
            },
            {
                ruleName: 'not-in-a-hidden-or-node_modules-folder',
                findReason: () => pathSegments.some((pathSegment) => pathSegment.includes('node_modules') || VSCodeWorkspaceService.isHiddenFolder(pathSegment))
                    ? `"${displayPath}" is in a hidden or node_modules folder, where Treecipe commands do not look for a home. Choose another directory.`
                    : undefined
            },
            {
                ruleName: 'not-behind-a-link',
                findReason: () => [...directoryPathsDownToChosen, newHomeFolderPath].some((candidatePath) => lookAt(candidatePath)?.isSymbolicLink() === true)
                    ? `"${displayPath}" is reached through a link, and a Treecipe home behind a link is not read. Choose the real directory.`
                    : undefined
            },
            {
                ruleName: 'is-a-directory',
                findReason: () => lookAt(resolvedHomeDirectoryPath)?.isDirectory()
                    ? undefined
                    : `"${displayPath}" is not a directory that exists. Choose a directory in the workspace.`
            },
            {
                ruleName: 'not-inside-another-home',
                findReason: () => {
                    const enclosingHomePath = findEnclosingHomePath();
                    return enclosingHomePath === undefined
                        ? undefined
                        : `"${displayPath}" is inside the Treecipe home "${displayPathOf(enclosingHomePath)}", whose folders are not searched for another home. Choose a directory outside it.`;
                }
            },
            {
                ruleName: 'home-folder-name-is-treecipe-in-lower-case',
                findReason: () => {
                    const homeFolderNameInAnotherCase = findHomeFolderNameInAnotherCase();
                    return homeFolderNameInAnotherCase === undefined
                        ? undefined
                        : `"${displayPath}" holds "${homeFolderNameInAnotherCase}", and a Treecipe home is found only in a folder named exactly "${homeFolderName}". Rename it to "${homeFolderName}" and run "Initiate Configuration File" again.`;
                }
            },
            {
                ruleName: 'home-folder-is-a-directory',
                findReason: () => {
                    const homeFolderStats = lookAt(newHomeFolderPath);
                    return homeFolderStats === undefined || homeFolderStats.isDirectory()
                        ? undefined
                        : `"${displayPathOf(newHomeFolderPath)}" exists and is not a folder, so a Treecipe home cannot be created there. Rename or remove it and run "Initiate Configuration File" again.`;
                }
            },
            {
                ruleName: 'not-already-a-home',
                findReason: () => lookAt(newConfigurationFilePath) === undefined
                    ? undefined
                    : `"${displayPathOf(newConfigurationFilePath)}" already exists and was not changed. Edit that file, or delete it and run "Initiate Configuration File" again.`
            },
            {
                ruleName: 'hides-no-other-home',
                findReason: async () => {
                    const homeBeneathPath = await findHomeBeneathNewHomeFolder();
                    return homeBeneathPath === undefined
                        ? undefined
                        : `"${displayPathOf(newHomeFolderPath)}" already holds the Treecipe home "${displayPathOf(homeBeneathPath)}", which no command would find once "${displayPathOf(newHomeFolderPath)}" is a home itself. Choose another directory, or move that home out first.`;
                }
            }
        ];

        for ( const homeDirectoryRule of homeDirectoryRules ) {
            const refusalReason = await homeDirectoryRule.findReason();
            if ( refusalReason !== undefined ) {
                return refusalReason;
            }
        }

        return undefined;

    }

    // isExistingConfigurationKept WRITES WITH wx, SO A CONFIG THAT APPEARED SINCE THE CHECK IS AN ERROR, NEVER REPLACED
    static async createTreecipeConfigFile(treecipeContrigurationDetail, expectedTreecipeDirectoryPath: string, isExistingConfigurationKept = false): Promise<string> {

        if (!fs.existsSync(expectedTreecipeDirectoryPath)) {
            fs.mkdirSync(expectedTreecipeDirectoryPath);
        }

        const configurationJsonData = JSON.stringify(treecipeContrigurationDetail, null, 4);

        const configurationFileName = this.getTreecipeConfigurationFileName();

        const pathToCreateConfigurationFile = `${ expectedTreecipeDirectoryPath}/${configurationFileName }`;
        
        if ( isExistingConfigurationKept ) {
            fs.writeFileSync(pathToCreateConfigurationFile, configurationJsonData, { flag: 'wx' });
        } else {
            fs.writeFileSync(pathToCreateConfigurationFile, configurationJsonData);
        }

        return pathToCreateConfigurationFile;

    }

    static async updateTreecipeConfigFile(treecipeContrigurationDetail) {

        const configurationFileName = this.getTreecipeConfigurationFileName();
        const workspaceRoot = VSCodeWorkspaceService.getWorkspaceRoot();
        const treecipeBaseDirectory = this.getDefaultTreecipeConfigurationFolderName();
        const expectedTreecipeDirectoryPath = path.join(workspaceRoot, treecipeBaseDirectory);

        const pathToCreateConfigurationFile = `${ expectedTreecipeDirectoryPath}/${configurationFileName }`;
        
        const configurationJsonData = JSON.stringify(treecipeContrigurationDetail, null, 4);
        fs.writeFileSync(pathToCreateConfigurationFile, configurationJsonData);

    }

    /*
        Every Treecipe home in the workspace (#850): each treecipe/ folder that holds a
        treecipe.config.json. No link is followed and a linked treecipe/ folder or config file is
        never read, because the files arrive with a cloned repository. A config that cannot be used
        is reported by file and never hides the other homes. Both lists are sorted with "<", so the
        order does not depend on the machine.
    */
    static async resolveTreecipeHomes(workspaceRoot: string): Promise<ITreecipeHomeResolution> {

        const resolvedWorkspaceRoot = path.resolve(workspaceRoot);
        const homeResolution: ITreecipeHomeResolution = { homes: [], skippedConfigurations: [] };

        // A FEW DIRECTORIES AT A TIME: LISTING A LARGE MONOREPO ALL AT ONCE HELD HUNDREDS OF MEGABYTES OF PENDING READS
        const directoriesListedAtOnce = 32;
        const directoryPathsToSearch = [resolvedWorkspaceRoot];
        while ( directoryPathsToSearch.length > 0 ) {
            const subdirectoryPathLists = await Promise.all(
                directoryPathsToSearch.splice(0, directoriesListedAtOnce)
                    .map((directoryPath) => this.collectTreecipeHomesInDirectory(directoryPath, resolvedWorkspaceRoot, homeResolution))
            );
            directoryPathsToSearch.push(...subdirectoryPathLists.flat());
        }

        const byText = (leftText: string, rightText: string) => ( leftText < rightText ? -1 : leftText > rightText ? 1 : 0 );
        homeResolution.homes.sort((leftHome, rightHome) => byText(leftHome.workspaceRelativeFolderPath, rightHome.workspaceRelativeFolderPath));
        homeResolution.skippedConfigurations.sort((leftSkipped, rightSkipped) => byText(leftSkipped.workspaceRelativeConfigurationFilePath, rightSkipped.workspaceRelativeConfigurationFilePath));

        return homeResolution;

    }

    // ADDS THE HOME THIS DIRECTORY HOLDS, IF ANY, AND RETURNS THE SUBDIRECTORIES STILL TO SEARCH
    private static async collectTreecipeHomesInDirectory(directoryPath: string,
                                                         resolvedWorkspaceRoot: string,
                                                         homeResolution: ITreecipeHomeResolution): Promise<string[]> {

        let directoryEntries: fs.Dirent[];
        try {
            directoryEntries = await fs.promises.readdir(directoryPath, { withFileTypes: true });
        } catch {
            // A DIRECTORY THAT CANNOT BE READ HOLDS NO HOME THIS USER COULD GENERATE INTO
            return [];
        }

        const homeFolderName = this.getDefaultTreecipeConfigurationFolderName();
        const subdirectoryPathsToSearch: string[] = [];

        for ( const directoryEntry of directoryEntries ) {

            const entryPath = path.join(directoryPath, directoryEntry.name);
            const isHomeFolderName = directoryEntry.name === homeFolderName;

            if ( isHomeFolderName && directoryEntry.isSymbolicLink() ) {
                homeResolution.skippedConfigurations.push({
                    workspaceRelativeConfigurationFilePath: this.toWorkspaceRelativeForwardSlashPath(path.join(entryPath, this.getTreecipeConfigurationFileName()), resolvedWorkspaceRoot),
                    reason: `"${this.toWorkspaceRelativeForwardSlashPath(entryPath, resolvedWorkspaceRoot)}" is a link, and a Treecipe home behind a link is not read. Replace the link with a real "${homeFolderName}" folder.`
                });
                continue;
            }

            // A DIRENT FROM readdir DESCRIBES THE LINK ITSELF, SO A LINKED DIRECTORY IS NOT A DIRECTORY HERE
            if ( !VSCodeWorkspaceService.isPossibleTreecipeUsableDirectory(directoryEntry) ) {
                continue;
            }

            // A HOME'S OWN FOLDERS HOLD RECIPES AND DATA SETS, NEVER ANOTHER HOME, AND CAN BE LARGE
            const isTreecipeHome = isHomeFolderName && this.addTreecipeHomeInFolder(entryPath, resolvedWorkspaceRoot, homeResolution);
            if ( !isTreecipeHome ) {
                subdirectoryPathsToSearch.push(entryPath);
            }

        }

        return subdirectoryPathsToSearch;

    }

    // false ONLY WHEN THE FOLDER HOLDS NO treecipe.config.json FILE AT ALL, SO IT IS AN ORDINARY FOLDER TO SEARCH
    private static addTreecipeHomeInFolder(homeFolderPath: string,
                                           resolvedWorkspaceRoot: string,
                                           homeResolution: ITreecipeHomeResolution): boolean {

        const configurationFilePath = path.join(homeFolderPath, this.getTreecipeConfigurationFileName());
        const workspaceRelativeConfigurationFilePath = this.toWorkspaceRelativeForwardSlashPath(configurationFilePath, resolvedWorkspaceRoot);
        const skip = (reason: string): true => {
            homeResolution.skippedConfigurations.push({ workspaceRelativeConfigurationFilePath, reason });
            return true;
        };

        let configurationFileStats: fs.Stats | undefined;
        try {
            configurationFileStats = fs.lstatSync(configurationFilePath, { throwIfNoEntry: false });
        } catch (error) {
            const failureReason = error instanceof Error ? error.message : String(error);
            return skip(`"${workspaceRelativeConfigurationFilePath}" could not be looked at: ${failureReason}. Check the permissions of its "${this.getDefaultTreecipeConfigurationFolderName()}" folder.`);
        }

        if ( configurationFileStats?.isSymbolicLink() ) {
            return skip(`"${workspaceRelativeConfigurationFilePath}" is a link, and a Treecipe configuration behind a link is not read. Replace the link with the file itself.`);
        }

        // A DIRECTORY, OR A PIPE THAT WOULD NEVER FINISH BEING READ, IS NOT A CONFIG FILE
        if ( !configurationFileStats?.isFile() ) {
            return false;
        }

        // A CONFIG IS A FEW HUNDRED BYTES; THE FILE ARRIVES WITH A CLONED REPOSITORY AND IS READ ON THE EXTENSION HOST'S THREAD
        const largestConfigurationFileBytes = 1024 * 1024;
        if ( configurationFileStats.size > largestConfigurationFileBytes ) {
            return skip(`"${workspaceRelativeConfigurationFilePath}" is ${configurationFileStats.size} bytes, more than the ${largestConfigurationFileBytes} a Treecipe configuration is read up to. Replace it by re-running "Initiate Configuration File".`);
        }

        if ( !SfdxProjectService.isPathContainedInWorkspace(configurationFilePath, resolvedWorkspaceRoot) ) {
            return skip(`"${workspaceRelativeConfigurationFilePath}" resolves to a file outside this workspace, so it is not read. Move the Treecipe home inside the workspace folder.`);
        }

        let configurationDetail: unknown;
        try {
            configurationDetail = JSON.parse(fs.readFileSync(configurationFilePath, 'utf-8'));
        } catch (error) {
            const failureReason = error instanceof Error ? error.message : String(error);
            return skip(`"${workspaceRelativeConfigurationFilePath}" could not be read as JSON: ${failureReason}. Fix the file, or delete it and re-run "Initiate Configuration File".`);
        }

        if ( configurationDetail === null || typeof configurationDetail !== 'object' || Array.isArray(configurationDetail) ) {
            return skip(`"${workspaceRelativeConfigurationFilePath}" does not hold a JSON object. Fix the file, or delete it and re-run "Initiate Configuration File".`);
        }

        const treecipeHome: ITreecipeHome = {
            workspaceRelativeFolderPath: this.toWorkspaceRelativeForwardSlashPath(homeFolderPath, resolvedWorkspaceRoot),
            folderPath: homeFolderPath,
            configurationFilePath
        };

        try {
            const configuredObjectsPath = Object.prototype.hasOwnProperty.call(configurationDetail, 'salesforceObjectsPath')
                ? (configurationDetail as TreecipeConfigDetail).salesforceObjectsPath
                : undefined;
            treecipeHome.objectsDirectoryPath = this.resolveConfiguredObjectsPath(configuredObjectsPath, resolvedWorkspaceRoot, workspaceRelativeConfigurationFilePath);
        } catch (error) {
            treecipeHome.objectsDirectoryProblem = error instanceof Error ? error.message : String(error);
        }

        homeResolution.homes.push(treecipeHome);
        return true;

    }

    private static toWorkspaceRelativeForwardSlashPath(targetPath: string, resolvedWorkspaceRoot: string): string {

        return path.relative(resolvedWorkspaceRoot, targetPath).split(path.sep).join('/');

    }

    // WORKSPACE-RELATIVE. WITH NO HOME GIVEN, THE WORKSPACE ROOT'S treecipe/ FOLDER
    private static buildFolderPathInTreecipeHome(folderName: string, treecipeHome?: ITreecipeHome): string {

        const homeFolderPath = treecipeHome?.workspaceRelativeFolderPath ?? this.getDefaultTreecipeConfigurationFolderName();
        return `${homeFolderPath}/${folderName}`;

    }

    static getSelectedDataFakerServiceConfig() {
        const selectedFakerServiceKey = "selectedFakerService";
        const fakerConfigurationSelection = this.getExtensionConfigValue(selectedFakerServiceKey);

        return fakerConfigurationSelection;
    }

    static getDefaultTreecipeConfigurationFolderName() {
        const defaultTreecipeConfigurationFolder = "treecipe";
        return defaultTreecipeConfigurationFolder;
    }

    static getGeneratedRecipesDefaultFolderName() {
        const generatedRecipesFolderName = 'GeneratedRecipes';
        return generatedRecipesFolderName;
    }

    static getGeneratedRecipesFolderPath(treecipeHome?: ITreecipeHome): string {

        return this.buildFolderPathInTreecipeHome(this.getGeneratedRecipesDefaultFolderName(), treecipeHome);

    }

    static getTreecipeConfigurationFileName() {
        const configurationFileName = "treecipe.config.json";
        return configurationFileName;
    }

    static getFakeDataSetsFolderName() {
        const fakeDataSetsFolderName = 'FakeDataSets';
        return fakeDataSetsFolderName;
    }

    static getFakeDataSetsFolderPath(treecipeHome?: ITreecipeHome): string {

        return this.buildFolderPathInTreecipeHome(this.getFakeDataSetsFolderName(), treecipeHome);

    }

    static getPicklistDependencyResultsFolderName() {
        const picklistDependencyResultsFolderName = 'PicklistDependencyResults';
        return picklistDependencyResultsFolderName;
    }

    static getPicklistDependencyResultsFolderPath(treecipeHome?: ITreecipeHome): string {

        return this.buildFolderPathInTreecipeHome(this.getPicklistDependencyResultsFolderName(), treecipeHome);

    }

    static getPicklistDependencySpecsFolderName() {
        const picklistDependencySpecsFolderName = 'PicklistDependencySpecs';
        return picklistDependencySpecsFolderName;
    }

    /*
        Sibling to the results folder, and deliberately NOT the Apex "classes" directory. The
        manifest is a json file, and a stray json in a package directory is not valid Salesforce
        metadata -- it would ride along into "sf project deploy" and fail the deploy it describes.
    */
    static getPicklistDependencySpecsFolderPath(treecipeHome?: ITreecipeHome): string {

        return this.buildFolderPathInTreecipeHome(this.getPicklistDependencySpecsFolderName(), treecipeHome);

    }

    static getTreecipeObjectsWrapperName() {

        const treecipeObjectsWrapperPrefix = 'treecipeObjectsWrapper';
        return treecipeObjectsWrapperPrefix;

    }

    static getBaseArtifactsFolderName() {
        const baseArtifactsFolderName = 'BaseArtifactFiles';
        return baseArtifactsFolderName;
    }

    static getDatasetCollectionApiFilesFolderName() {
        const collectionsApiFilesFolderName = 'DatasetFilesForCollectionsApi';
        return collectionsApiFilesFolderName;
    }

    static getDatasetFilesForCollectionsApiFolderName() {
        const datasetFilesForCollectionsApiFolderName = 'DatasetFilesForCollectionsApi';
        return datasetFilesForCollectionsApiFolderName;
    }


}