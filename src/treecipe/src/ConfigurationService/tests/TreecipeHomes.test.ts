import { ConfigurationService, ITreecipeHomeResolution } from '../ConfigurationService';
import { SfdxProjectService } from '../../SfdxProjectService/SfdxProjectService';

import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn() },
    window: { showWarningMessage: jest.fn() },
    ConfigurationTarget: { Workspace: 2 }
}), { virtual: true });

const multiDomainFixturePath = path.join(__dirname, 'mocks', 'multiDomainWorkspace');
const configurationFileName = 'treecipe.config.json';

describe('ConfigurationService.resolveTreecipeHomes', () => {

    let temporaryRoot: string;
    let workspaceRoot: string;

    const writeWorkspaceFile = (workspaceRelativeFilePath: string, fileText: string) => {
        const filePath = path.join(workspaceRoot, ...workspaceRelativeFilePath.split('/'));
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, fileText);
    };

    const validConfigurationText = JSON.stringify({ salesforceObjectsPath: './force-app/main/default/objects/', dataFakerService: 'faker-js' });

    const homeFolderPaths = (homeResolution: ITreecipeHomeResolution) => homeResolution.homes.map((treecipeHome) => treecipeHome.workspaceRelativeFolderPath);

    beforeEach(() => {
        temporaryRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-homes-')));
        workspaceRoot = path.join(temporaryRoot, 'workspace');
        fs.mkdirSync(workspaceRoot);
    });

    afterEach(() => {
        fs.rmSync(temporaryRoot, { recursive: true, force: true });
    });

    describe('a workspace with only the root treecipe/', () => {

        test('resolves to that single home, with the paths every caller builds today', async () => {

            writeWorkspaceFile(`treecipe/${configurationFileName}`, validConfigurationText);

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeResolution.skippedConfigurations).toEqual([]);
            expect(homeResolution.homes).toEqual([{
                workspaceRelativeFolderPath: 'treecipe',
                folderPath: path.join(workspaceRoot, 'treecipe'),
                configurationFilePath: ConfigurationService.buildDefaultTreecipeConfigurationFilePath(workspaceRoot),
                objectsDirectoryPath: path.join(workspaceRoot, 'force-app', 'main', 'default', 'objects')
            }]);

            const rootHome = homeResolution.homes[0];
            expect(ConfigurationService.getGeneratedRecipesFolderPath(rootHome)).toBe(ConfigurationService.getGeneratedRecipesFolderPath());
            expect(ConfigurationService.getFakeDataSetsFolderPath(rootHome)).toBe(ConfigurationService.getFakeDataSetsFolderPath());
            expect(ConfigurationService.getPicklistDependencyResultsFolderPath(rootHome)).toBe(ConfigurationService.getPicklistDependencyResultsFolderPath());
            expect(ConfigurationService.getPicklistDependencySpecsFolderPath(rootHome)).toBe(ConfigurationService.getPicklistDependencySpecsFolderPath());

        });

        test('a workspace with no configuration anywhere has no homes and nothing skipped', async () => {

            writeWorkspaceFile('force-app/main/default/objects/Account/Account.object-meta.xml', '<CustomObject/>');

            expect(await ConfigurationService.resolveTreecipeHomes(workspaceRoot)).toEqual({ homes: [], skippedConfigurations: [] });

        });

    });

    describe('the multi-domain workspace fixture', () => {

        beforeEach(() => {
            fs.cpSync(multiDomainFixturePath, workspaceRoot, { recursive: true });
        });

        test('returns every home, sorted with "<" by its workspace-relative folder', async () => {

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).toEqual([
                'domains/legacy/treecipe',
                'domains/sales/treecipe',
                'domains/service/treecipe',
                'treecipe'
            ]);
            expect(homeResolution.skippedConfigurations).toEqual([]);

        });

        test('the fixture read where it is checked in gives the same homes', async () => {

            expect(homeFolderPaths(await ConfigurationService.resolveTreecipeHomes(multiDomainFixturePath)))
                .toEqual(homeFolderPaths(await ConfigurationService.resolveTreecipeHomes(workspaceRoot)));

        });

        test('each home carries its own config file and its objects directory, resolved against the workspace', async () => {

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);
            const salesHome = homeResolution.homes.find((treecipeHome) => treecipeHome.workspaceRelativeFolderPath === 'domains/sales/treecipe');

            expect(salesHome).toEqual({
                workspaceRelativeFolderPath: 'domains/sales/treecipe',
                folderPath: path.join(workspaceRoot, 'domains', 'sales', 'treecipe'),
                configurationFilePath: path.join(workspaceRoot, 'domains', 'sales', 'treecipe', configurationFileName),
                objectsDirectoryPath: path.join(workspaceRoot, 'domains', 'sales', 'main', 'default', 'objects')
            });

        });

        test('a home\'s folders are built inside it', async () => {

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);
            const salesHome = homeResolution.homes.find((treecipeHome) => treecipeHome.workspaceRelativeFolderPath === 'domains/sales/treecipe');

            expect(ConfigurationService.getGeneratedRecipesFolderPath(salesHome)).toBe('domains/sales/treecipe/GeneratedRecipes');
            expect(ConfigurationService.getFakeDataSetsFolderPath(salesHome)).toBe('domains/sales/treecipe/FakeDataSets');
            expect(ConfigurationService.getPicklistDependencyResultsFolderPath(salesHome)).toBe('domains/sales/treecipe/PicklistDependencyResults');
            expect(ConfigurationService.getPicklistDependencySpecsFolderPath(salesHome)).toBe('domains/sales/treecipe/PicklistDependencySpecs');

        });

        test('a home whose salesforceObjectsPath is refused stays a home, with the refusal naming its config file', async () => {

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);
            const legacyHome = homeResolution.homes.find((treecipeHome) => treecipeHome.workspaceRelativeFolderPath === 'domains/legacy/treecipe');

            expect(legacyHome.objectsDirectoryPath).toBeUndefined();
            expect(legacyHome.objectsDirectoryProblem).toStartWith('"salesforceObjectsPath" in domains/legacy/treecipe/treecipe.config.json is "/opt/legacy/objects/", which is an absolute path.');

        });

        test('a home with a salesforceObjectsPath outside the workspace, or none, stays a home with its problem', async () => {

            writeWorkspaceFile(`domains/escape/treecipe/${configurationFileName}`, JSON.stringify({ salesforceObjectsPath: '../outside/objects' }));
            writeWorkspaceFile(`domains/unset/treecipe/${configurationFileName}`, '{}');

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);
            const problemByHome = Object.fromEntries(homeResolution.homes.map((treecipeHome) => [treecipeHome.workspaceRelativeFolderPath, treecipeHome.objectsDirectoryProblem]));

            expect(problemByHome['domains/escape/treecipe']).toInclude('is outside this workspace');
            expect(problemByHome['domains/unset/treecipe']).toInclude('in domains/unset/treecipe/treecipe.config.json is undefined, which is not a path');
            expect(problemByHome['domains/sales/treecipe']).toBeUndefined();

        });

        test('a malformed treecipe.config.json is reported by file and does not hide the other homes', async () => {

            writeWorkspaceFile(`domains/broken/treecipe/${configurationFileName}`, '{ "salesforceObjectsPath": ');
            writeWorkspaceFile(`domains/list/treecipe/${configurationFileName}`, '[]');

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).toEqual(['domains/legacy/treecipe', 'domains/sales/treecipe', 'domains/service/treecipe', 'treecipe']);
            expect(homeResolution.skippedConfigurations.map((skipped) => skipped.workspaceRelativeConfigurationFilePath))
                .toEqual(['domains/broken/treecipe/treecipe.config.json', 'domains/list/treecipe/treecipe.config.json']);
            expect(homeResolution.skippedConfigurations[0].reason).toStartWith('"domains/broken/treecipe/treecipe.config.json" could not be read as JSON: ');
            expect(homeResolution.skippedConfigurations[1].reason).toStartWith('"domains/list/treecipe/treecipe.config.json" does not hold a JSON object.');

        });

        test('node_modules, hidden folders and a home\'s own folders are not searched', async () => {

            writeWorkspaceFile(`node_modules/some-package/treecipe/${configurationFileName}`, validConfigurationText);
            writeWorkspaceFile(`.sfdx/treecipe/${configurationFileName}`, validConfigurationText);
            writeWorkspaceFile(`domains/sales/.cache/treecipe/${configurationFileName}`, validConfigurationText);
            writeWorkspaceFile(`domains/sales/treecipe/FakeDataSets/copied/treecipe/${configurationFileName}`, validConfigurationText);

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).toEqual(['domains/legacy/treecipe', 'domains/sales/treecipe', 'domains/service/treecipe', 'treecipe']);
            expect(homeResolution.skippedConfigurations).toEqual([]);

        });

        test('a treecipe folder with no config is an ordinary folder, and a home beneath it is found', async () => {

            writeWorkspaceFile(`src/treecipe/src/domain/treecipe/${configurationFileName}`, validConfigurationText);
            fs.mkdirSync(path.join(workspaceRoot, 'docs', 'treecipe', configurationFileName), { recursive: true });

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).toContain('src/treecipe/src/domain/treecipe');
            expect(homeFolderPaths(homeResolution)).not.toContain('src/treecipe');
            expect(homeFolderPaths(homeResolution)).not.toContain('docs/treecipe');
            expect(homeResolution.skippedConfigurations).toEqual([]);

        });

        test('a linked treecipe folder is skipped by name and what it points at is never read', async () => {

            const outsideHomePath = path.join(temporaryRoot, 'outside', 'treecipe');
            fs.mkdirSync(outsideHomePath, { recursive: true });
            fs.writeFileSync(path.join(outsideHomePath, configurationFileName), validConfigurationText);
            fs.mkdirSync(path.join(workspaceRoot, 'domains', 'linked'));
            fs.symlinkSync(outsideHomePath, path.join(workspaceRoot, 'domains', 'linked', 'treecipe'), 'dir');
            const readFileSpy = jest.spyOn(fs, 'readFileSync');

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).not.toContain('domains/linked/treecipe');
            expect(homeResolution.skippedConfigurations).toEqual([{
                workspaceRelativeConfigurationFilePath: 'domains/linked/treecipe/treecipe.config.json',
                reason: '"domains/linked/treecipe" is a link, and a Treecipe home behind a link is not read. Replace the link with a real "treecipe" folder.'
            }]);
            expect(readFileSpy.mock.calls.map(([readPath]) => String(readPath)).filter((readPath) => readPath.includes('linked') || readPath.includes('outside'))).toEqual([]);

        });

        test('a linked treecipe.config.json is skipped by name and never read', async () => {

            const outsideConfigurationPath = path.join(temporaryRoot, 'outside.config.json');
            fs.writeFileSync(outsideConfigurationPath, validConfigurationText);
            fs.mkdirSync(path.join(workspaceRoot, 'domains', 'linkedFile', 'treecipe'), { recursive: true });
            fs.symlinkSync(outsideConfigurationPath, path.join(workspaceRoot, 'domains', 'linkedFile', 'treecipe', configurationFileName), 'file');

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).not.toContain('domains/linkedFile/treecipe');
            expect(homeResolution.skippedConfigurations).toEqual([{
                workspaceRelativeConfigurationFilePath: 'domains/linkedFile/treecipe/treecipe.config.json',
                reason: '"domains/linkedFile/treecipe/treecipe.config.json" is a link, and a Treecipe configuration behind a link is not read. Replace the link with the file itself.'
            }]);

        });

        test('a home behind a linked domain directory is not followed', async () => {

            const outsideDomainPath = path.join(temporaryRoot, 'outsideDomain');
            fs.mkdirSync(path.join(outsideDomainPath, 'treecipe'), { recursive: true });
            fs.writeFileSync(path.join(outsideDomainPath, 'treecipe', configurationFileName), validConfigurationText);
            fs.symlinkSync(outsideDomainPath, path.join(workspaceRoot, 'domains', 'shared'), 'dir');

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).not.toContain('domains/shared/treecipe');
            expect(homeResolution.skippedConfigurations).toEqual([]);

        });

        test('a config the containment check refuses is skipped by name and never read', async () => {

            const salesConfigurationPath = path.join(workspaceRoot, 'domains', 'sales', 'treecipe', configurationFileName);
            const isPathContained = SfdxProjectService.isPathContainedInWorkspace.bind(SfdxProjectService);
            jest.spyOn(SfdxProjectService, 'isPathContainedInWorkspace').mockImplementation((resolvedPath: string, resolvedWorkspaceRoot: string) => (
                resolvedPath !== salesConfigurationPath && isPathContained(resolvedPath, resolvedWorkspaceRoot)
            ));
            const readFileSpy = jest.spyOn(fs, 'readFileSync');

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).toEqual(['domains/legacy/treecipe', 'domains/service/treecipe', 'treecipe']);
            expect(homeResolution.skippedConfigurations).toEqual([{
                workspaceRelativeConfigurationFilePath: 'domains/sales/treecipe/treecipe.config.json',
                reason: '"domains/sales/treecipe/treecipe.config.json" resolves to a file outside this workspace, so it is not read. Move the Treecipe home inside the workspace folder.'
            }]);
            expect(readFileSpy).not.toHaveBeenCalledWith(salesConfigurationPath, 'utf-8');

        });

        test('a config that cannot be looked at is reported by file and does not hide the other homes', async () => {

            const salesConfigurationPath = path.join(workspaceRoot, 'domains', 'sales', 'treecipe', configurationFileName);
            const lstatSync = fs.lstatSync.bind(fs) as typeof fs.lstatSync;
            jest.spyOn(fs, 'lstatSync').mockImplementation(((statPath: fs.PathLike, options?: fs.StatSyncOptions) => {
                if ( statPath === salesConfigurationPath ) {
                    throw new Error('EACCES: permission denied, lstat');
                }
                return lstatSync(statPath, options);
            }) as typeof fs.lstatSync);

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).toEqual(['domains/legacy/treecipe', 'domains/service/treecipe', 'treecipe']);
            expect(homeResolution.skippedConfigurations).toEqual([{
                workspaceRelativeConfigurationFilePath: 'domains/sales/treecipe/treecipe.config.json',
                reason: '"domains/sales/treecipe/treecipe.config.json" could not be looked at: EACCES: permission denied, lstat. Check the permissions of its "treecipe" folder.'
            }]);

        });

        // WINDOWS HAS NO mkfifo; CI RUNS ON LINUX
        const testWherePipesExist = process.platform === 'win32' ? test.skip : test;
        testWherePipesExist('a treecipe.config.json that is a pipe is never opened', async () => {

            const pipeHomePath = path.join(workspaceRoot, 'domains', 'pipe', 'treecipe');
            fs.mkdirSync(pipeHomePath, { recursive: true });
            execFileSync('mkfifo', [path.join(pipeHomePath, configurationFileName)]);

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).not.toContain('domains/pipe/treecipe');
            expect(homeResolution.skippedConfigurations).toEqual([]);

        });

        test('a config larger than a megabyte is reported by file and never read', async () => {

            writeWorkspaceFile(`domains/huge/treecipe/${configurationFileName}`, `{"salesforceObjectsPath":"${'a'.repeat(1024 * 1024)}"}`);
            const readFileSpy = jest.spyOn(fs, 'readFileSync');

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).not.toContain('domains/huge/treecipe');
            expect(homeResolution.skippedConfigurations).toHaveLength(1);
            expect(homeResolution.skippedConfigurations[0].reason).toStartWith('"domains/huge/treecipe/treecipe.config.json" is 1048604 bytes, more than the 1048576 a Treecipe configuration is read up to.');
            expect(readFileSpy).not.toHaveBeenCalledWith(path.join(workspaceRoot, 'domains', 'huge', 'treecipe', configurationFileName), 'utf-8');

        });

        test('a workspace wider than one batch of directories is searched to the end', async () => {

            for ( let domainNumber = 0; domainNumber < 70; domainNumber++ ) {
                writeWorkspaceFile(`wide/domain${domainNumber}/nested/treecipe/${configurationFileName}`, validConfigurationText);
            }

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution).filter((homeFolderPath) => homeFolderPath.startsWith('wide/'))).toHaveLength(70);

        });

        test('a directory that cannot be listed is passed over', async () => {

            const readdir = fs.promises.readdir.bind(fs.promises) as typeof fs.promises.readdir;
            const serviceDomainPath = path.join(workspaceRoot, 'domains', 'service');
            jest.spyOn(fs.promises, 'readdir').mockImplementation(((directoryPath: string, options: { withFileTypes: true }) => (
                directoryPath === serviceDomainPath ? Promise.reject(new Error('EACCES')) : readdir(directoryPath, options)
            )) as unknown as typeof fs.promises.readdir);

            const homeResolution = await ConfigurationService.resolveTreecipeHomes(workspaceRoot);

            expect(homeFolderPaths(homeResolution)).toEqual(['domains/legacy/treecipe', 'domains/sales/treecipe', 'treecipe']);

        });

    });

});

describe('ConfigurationService.findTreecipeHomeDirectoryRefusal (#851)', () => {

    let temporaryRoot: string;
    let workspaceRoot: string;

    const directoryPathOf = (workspaceRelativeDirectoryPath: string) => path.join(workspaceRoot, ...workspaceRelativeDirectoryPath.split('/'));
    const refusalOf = (workspaceRelativeDirectoryPath: string) => ConfigurationService.findTreecipeHomeDirectoryRefusal(directoryPathOf(workspaceRelativeDirectoryPath), workspaceRoot);

    beforeEach(() => {
        temporaryRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-home-directory-')));
        workspaceRoot = path.join(temporaryRoot, 'workspace');
        fs.cpSync(multiDomainFixturePath, workspaceRoot, { recursive: true });
        fs.mkdirSync(directoryPathOf('domains/marketing'));
    });

    afterEach(() => {
        fs.rmSync(temporaryRoot, { recursive: true, force: true });
    });

    test('a directory of the workspace with no home in it is not refused, with or without an empty treecipe folder', async () => {

        expect(await refusalOf('domains/marketing')).toBeUndefined();

        fs.mkdirSync(directoryPathOf('domains/marketing/treecipe'));

        expect(await refusalOf('domains/marketing')).toBeUndefined();

    });

    test('a directory outside the workspace is refused by its full path, as is one named with "../"', async () => {

        const outsideDirectoryPath = path.join(temporaryRoot, 'elsewhere');
        fs.mkdirSync(outsideDirectoryPath);
        const expectedRefusal = `"${outsideDirectoryPath}" is outside this workspace, so no Treecipe home was created there. Choose a directory inside "${workspaceRoot}".`;

        expect(await ConfigurationService.findTreecipeHomeDirectoryRefusal(outsideDirectoryPath, workspaceRoot)).toBe(expectedRefusal);
        expect(await ConfigurationService.findTreecipeHomeDirectoryRefusal(path.join(workspaceRoot, '..', 'elsewhere'), workspaceRoot)).toBe(expectedRefusal);

    });

    test('a link inside the workspace to a directory outside it is refused as outside the workspace', async () => {

        const outsideDirectoryPath = path.join(temporaryRoot, 'elsewhere');
        fs.mkdirSync(outsideDirectoryPath);
        fs.symlinkSync(outsideDirectoryPath, directoryPathOf('domains/linkedOut'), 'dir');

        expect(await refusalOf('domains/linkedOut')).toContain('is outside this workspace');

    });

    test.each([
        ['a hidden folder', 'domains/.cache/sales'],
        ['a node_modules folder', 'node_modules/some-package']
    ])('a directory in %s is refused, since no command looks for a home there', async (_description, workspaceRelativeDirectoryPath) => {

        fs.mkdirSync(directoryPathOf(workspaceRelativeDirectoryPath), { recursive: true });

        expect(await refusalOf(workspaceRelativeDirectoryPath)).toBe(
            `"${workspaceRelativeDirectoryPath}" is in a hidden or node_modules folder, where Treecipe commands do not look for a home. Choose another directory.`
        );

    });

    test.each([
        ['the chosen directory is a link', 'domains/linkedSales', 'domains/linkedSales'],
        ['a directory above it is a link', 'domains/linkedSales', 'domains/linkedSales/main'],
        ['its treecipe folder is a link', 'domains/marketing/treecipe', 'domains/marketing']
    ])('when %s to a place inside the workspace, it is refused as behind a link', async (_description, linkPath, chosenDirectoryPath) => {

        fs.mkdirSync(directoryPathOf('domains/realTarget/main'), { recursive: true });
        fs.symlinkSync(directoryPathOf('domains/realTarget'), directoryPathOf(linkPath), 'dir');

        expect(await refusalOf(chosenDirectoryPath)).toBe(
            `"${chosenDirectoryPath}" is reached through a link, and a Treecipe home behind a link is not read. Choose the real directory.`
        );

    });

    test('a directory inside another home is refused, naming that home', async () => {

        fs.mkdirSync(directoryPathOf('domains/sales/treecipe/GeneratedRecipes'), { recursive: true });

        expect(await refusalOf('domains/sales/treecipe/GeneratedRecipes')).toBe(
            '"domains/sales/treecipe/GeneratedRecipes" is inside the Treecipe home "domains/sales/treecipe", whose folders are not searched for another home. Choose a directory outside it.'
        );

    });

    test('a directory inside a folder named treecipe that holds no configuration is not refused', async () => {

        fs.mkdirSync(directoryPathOf('src/treecipe/src'), { recursive: true });

        expect(await refusalOf('src/treecipe/src')).toBeUndefined();

    });

    test('a directory that already holds a home is refused, naming the file and what to do', async () => {

        expect(await refusalOf('domains/sales')).toBe(
            '"domains/sales/treecipe/treecipe.config.json" already exists and was not changed. Edit that file, or delete it and run "Initiate Configuration File" again.'
        );

    });

    test('a configuration that is a link to nothing still counts as already there', async () => {

        fs.mkdirSync(directoryPathOf('domains/marketing/treecipe'));
        fs.symlinkSync(path.join(temporaryRoot, 'gone.json'), directoryPathOf('domains/marketing/treecipe/treecipe.config.json'));

        expect(await refusalOf('domains/marketing')).toContain('already exists and was not changed');

    });

    test('a directory whose empty-of-config treecipe folder holds another home is refused, since that home would no longer be found', async () => {

        fs.mkdirSync(directoryPathOf('src/treecipe/inner/treecipe'), { recursive: true });
        fs.writeFileSync(directoryPathOf('src/treecipe/inner/treecipe/treecipe.config.json'), '{ "salesforceObjectsPath": "./force-app/main/default/objects/" }');
        expect((await ConfigurationService.resolveTreecipeHomes(workspaceRoot)).homes.map(home => home.workspaceRelativeFolderPath)).toContain('src/treecipe/inner/treecipe');

        expect(await refusalOf('src')).toBe(
            '"src/treecipe" already holds the Treecipe home "src/treecipe/inner/treecipe", which no command would find once "src/treecipe" is a home itself. Choose another directory, or move that home out first.'
        );

    });

    test('a directory under a treecipe folder whose configuration is a link is refused as inside that home, as the walk does not search it', async () => {

        fs.mkdirSync(directoryPathOf('domains/marketing/treecipe/notes'), { recursive: true });
        fs.symlinkSync(path.join(temporaryRoot, 'gone.json'), directoryPathOf('domains/marketing/treecipe/treecipe.config.json'));

        expect(await refusalOf('domains/marketing/treecipe/notes')).toContain('is inside the Treecipe home "domains/marketing/treecipe"');

    });

    test('a directory under a treecipe folder whose "configuration" is a directory is not refused, as the walk searches it', async () => {

        fs.mkdirSync(directoryPathOf('domains/marketing/treecipe/treecipe.config.json'), { recursive: true });
        fs.mkdirSync(directoryPathOf('domains/marketing/treecipe/notes'));

        expect(await refusalOf('domains/marketing/treecipe/notes')).toBeUndefined();

    });

    test('a directory whose treecipe is a file is refused by name, not thrown', async () => {

        fs.writeFileSync(directoryPathOf('domains/marketing/treecipe'), 'not a folder');

        expect(await refusalOf('domains/marketing')).toBe(
            '"domains/marketing/treecipe" exists and is not a folder, so a Treecipe home cannot be created there. Rename or remove it and run "Initiate Configuration File" again.'
        );

    });

    test.each([
        ['does not exist', 'domains/gone'],
        ['is a file', 'domains/sales/treecipe/treecipe.config.json']
    ])('a chosen path that %s is refused as not a directory', async (_description, workspaceRelativePath) => {

        expect(await refusalOf(workspaceRelativePath)).toBe(`"${workspaceRelativePath}" is not a directory that exists. Choose a directory in the workspace.`);

    });

    test('a directory holding the home folder name in another case is refused, since only "treecipe" is found', async () => {

        fs.mkdirSync(directoryPathOf('domains/marketing/Treecipe'));

        expect(await refusalOf('domains/marketing')).toBe(
            '"domains/marketing" holds "Treecipe", and a Treecipe home is found only in a folder named exactly "treecipe". Rename it to "treecipe" and run "Initiate Configuration File" again.'
        );

    });

    test('createTreecipeConfigFile asked to keep an existing configuration throws instead of replacing one that appeared since the check', async () => {

        const salesHomeFolderPath = directoryPathOf('domains/sales/treecipe');
        const salesConfigurationBefore = fs.readFileSync(path.join(salesHomeFolderPath, configurationFileName), 'utf8');

        await expect(ConfigurationService.createTreecipeConfigFile({ salesforceObjectsPath: './new/' }, salesHomeFolderPath, true)).rejects.toThrow('EEXIST');

        expect(fs.readFileSync(path.join(salesHomeFolderPath, configurationFileName), 'utf8')).toBe(salesConfigurationBefore);

    });

});
