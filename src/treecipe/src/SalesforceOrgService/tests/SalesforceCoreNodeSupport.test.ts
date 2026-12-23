import * as fs from 'fs';
import * as path from 'path';

// @salesforce/core depends on semver, and npm installs it at the top level
const semver = require('semver');

/*
    @salesforce/core and everything under it ship in the .vsix and load when the extension starts,
    on the Node inside the reader's VS Code. @salesforce/core 9 needs Node 22 (undici 8 throws as it
    loads on Node 20), so on the oldest supported VS Code no command would work (#785). npm only
    warns about an engine it does not meet, and CI's own Node says nothing about VS Code's.
*/
const OLDEST_SUPPORTED_VSCODE = { enginesRange: '^1.94.0', nodeVersion: '20.16.0' };

type LockedPackage = { version?: string; dev?: boolean; engines?: { node?: string } };

const REPOSITORY_ROOT_PATH = path.resolve(__dirname, '../../../../..');

function readRepositoryJson(fileName: string) {
    return JSON.parse(fs.readFileSync(path.join(REPOSITORY_ROOT_PATH, fileName), 'utf8'));
}

function listShippedPackagesRefusingNode(lockedPackages: Record<string, LockedPackage>, nodeVersion: string): string[] {
    return Object.entries(lockedPackages)
        .filter(([packagePath, lockedPackage]) => packagePath !== '' && !lockedPackage.dev)
        .filter(([, lockedPackage]) => lockedPackage.engines?.node && !semver.satisfies(nodeVersion, lockedPackage.engines.node))
        .map(([packagePath, lockedPackage]) => `${packagePath}@${lockedPackage.version} needs Node ${lockedPackage.engines.node}`);
}

describe('every shipped package runs on the Node of the oldest supported VS Code (#785)', () => {

    it('knows the Node version of the VS Code that engines.vscode names', () => {
        // On a new floor, read the Electron version in microsoft/vscode's .npmrc at that tag, then node_version in that Electron's DEPS
        expect(readRepositoryJson('package.json').engines.vscode).toBe(OLDEST_SUPPORTED_VSCODE.enginesRange);
    });

    it('ships no package that refuses that Node', () => {
        const lockedPackages = readRepositoryJson('package-lock.json').packages;

        expect(lockedPackages['node_modules/@salesforce/core'].engines.node).toBeString();
        expect(listShippedPackagesRefusingNode(lockedPackages, OLDEST_SUPPORTED_VSCODE.nodeVersion)).toEqual([]);
    });

    it('names a shipped package that needs a newer Node, and ignores a dev-only one', () => {
        const lockedPackages = {
            '': { engines: { node: '>=99' } },
            'node_modules/undici': { version: '8.14.1', engines: { node: '>=22.19.0' } },
            'node_modules/ajv': { version: '8.20.0' },
            'node_modules/build-tool': { version: '1.0.0', dev: true, engines: { node: '>=22' } }
        };

        expect(listShippedPackagesRefusingNode(lockedPackages, '20.16.0')).toEqual(['node_modules/undici@8.14.1 needs Node >=22.19.0']);
    });

});
