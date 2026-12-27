import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { FakerJSRecipeProcessor } from '../FakerJSRecipeProcessor';

jest.mock('vscode', () => ({}), { virtual: true });

/*
    A recipe can arrive with a cloned repository, and js-yaml 4.1.0 took time that grew with the square
    of these recipes' size, freezing VS Code (#786). Each is sized so that 4.1.0 needs well over the limit.
*/
const LOAD_CPU_TIME_LIMIT_MILLISECONDS = 1000;

const repeatLine = (lineCount: number, buildLine: (lineIndex: number) => string): string =>
    Array.from({ length: lineCount }, (_, lineIndex) => buildLine(lineIndex)).join('\n');

function buildMergeKeyChainRecipe(linkCount: number): string {
    const linkLines = repeatLine(linkCount, linkIndex =>
        `    Field${linkIndex}__c: &link${linkIndex} { ${linkIndex === 0 ? '' : `<<: *link${linkIndex - 1}, `}key${linkIndex}: 1 }`);
    return `- object: Account\n  fields:\n${linkLines}\n`;
}

function buildOrderedMapRecipe(entryCount: number): string {
    return `- object: Account\n  fields: !!omap\n${repeatLine(entryCount, entryIndex => `    - Field${entryIndex}__c: 1`)}\n`;
}

function buildRepeatedAliasRecipe(repeatCount: number): string {
    const mergedKeys = Array.from({ length: repeatCount }, (_, keyIndex) => `key${keyIndex}: 1`).join(', ');
    return `- object: Account\n  fields: &merged { ${mergedKeys} }\n- object: Contact\n  fields: { <<: [${Array(repeatCount).fill('*merged').join(', ')}] }\n`;
}

function buildEmptyMergeSourcesRecipe(sourceCount: number): string {
    const mergingLines = repeatLine(sourceCount, fieldIndex => `    Field${fieldIndex}__c: { <<: *sources }`);
    return `- object: &empty {}\n- object: &sources [${Array(sourceCount).fill('*empty').join(', ')}]\n- object: Account\n  fields:\n${mergingLines}\n`;
}

function buildNestedFriendsRecipe(nestingLevelCount: number): string {
    const nestedLines = repeatLine(nestingLevelCount, levelIndex => {
        const indent = '    '.repeat(levelIndex);
        return `${indent}  friends:\n${indent}    - object: Level${levelIndex + 1}__c\n${indent}      fields:\n${indent}        Name: Acme`;
    });
    return `- object: Account\n${nestedLines}\n`;
}

// CPU TIME, NOT THE CLOCK: A BUSY BUILD MACHINE STRETCHES THE CLOCK PAST THE LIMIT ON ITS OWN
function readCpuMillisecondsSince(startedAt: NodeJS.CpuUsage): number {
    const { user, system } = process.cpuUsage(startedAt);
    return ( user + system ) / 1000;
}

function loadWithTiming(recipeYaml: string): { loadedRecipe?: unknown; refusalReason?: string; cpuMilliseconds: number } {
    const startedAt = process.cpuUsage();
    try {
        const loadedRecipe = FakerJSRecipeProcessor.loadRecipeYaml(recipeYaml);
        return { loadedRecipe: loadedRecipe, cpuMilliseconds: readCpuMillisecondsSince(startedAt) };
    } catch (loadError) {
        return { refusalReason: ( loadError as { reason?: string } ).reason, cpuMilliseconds: readCpuMillisecondsSince(startedAt) };
    }
}

describe('FakerJSRecipeProcessor.loadRecipeYaml, given a recipe built to exhaust the CPU (#786)', () => {

    test.each([
        ['a chain of merge keys', buildMergeKeyChainRecipe(6000), 'merge keys exceeded maxTotalMergeKeys (10000)'],
        ['one alias merged thousands of times', buildRepeatedAliasRecipe(6000), 'abnormal merge sequence size'],
        ['thousands of empty merge sources', buildEmptyMergeSourcesRecipe(16000), 'abnormal merge sequence size']
    ])('refuses %s, in time', (_attack, recipeYaml, expectedReason) => {

        const { refusalReason, cpuMilliseconds } = loadWithTiming(recipeYaml);

        expect(cpuMilliseconds).toBeLessThan(LOAD_CPU_TIME_LIMIT_MILLISECONDS);
        expect(refusalReason).toBe(expectedReason);

    });

    test('loads an !!omap of many entries, in time', () => {

        const { loadedRecipe, cpuMilliseconds } = loadWithTiming(buildOrderedMapRecipe(60000));

        expect(cpuMilliseconds).toBeLessThan(LOAD_CPU_TIME_LIMIT_MILLISECONDS);
        expect(( loadedRecipe as Array<{ fields: unknown[] }> )[0].fields).toHaveLength(60000);

    });

});

describe('FakerJSRecipeProcessor.loadRecipeYaml, what js-yaml 4.3.3 limits in an ordinary recipe (#786)', () => {

    test('loads friends nested 48 levels deep, and refuses a 49th naming the limit', () => {

        expect(loadWithTiming(buildNestedFriendsRecipe(48)).loadedRecipe).toBeArrayOfSize(1);
        expect(loadWithTiming(buildNestedFriendsRecipe(49)).refusalReason).toBe('nesting exceeded maxDepth (100)');

    });

    test('loads a number typed with underscores as text, and any other number as a number', () => {

        expect(FakerJSRecipeProcessor.loadRecipeYaml('- fields:\n    Typed__c: 1_000\n    Plain__c: 1000\n    Decimal__c: 10.5\n'))
            .toEqual([{ fields: { Typed__c: '1_000', Plain__c: 1000, Decimal__c: 10.5 } }]);

    });

});

describe('FakerJSRecipeProcessor.generateFakeDataBySelectedRecipeFile, given a recipe with aliases (#856)', () => {

    let recipeFolderPath: string;

    beforeEach(() => { recipeFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-recipe-')); });
    afterEach(() => fs.rmSync(recipeFolderPath, { recursive: true, force: true }));

    const generateRecords = async (recipeYaml: string): Promise<unknown> => {
        const recipeFilePath = path.join(recipeFolderPath, 'recipe.yml');
        fs.writeFileSync(recipeFilePath, recipeYaml);
        return JSON.parse(await new FakerJSRecipeProcessor().generateFakeDataBySelectedRecipeFile(recipeFilePath));
    };

    test('refuses one whose aliases stand for far more than the file', async () => {

        // 18 LEVELS: OVER THE LIMIT, YET SMALL ENOUGH TO RUN IF THE CHECK IS EVER LOST
        const doublingLines = Array.from({ length: 18 }, (_, levelIndex) => `    Level${levelIndex + 1}__c: &level${levelIndex + 1} [*level${levelIndex}, *level${levelIndex}]\n`);
        await expect(generateRecords(`- object: Account\n  fields:\n    Level0__c: &level0 [1, 1]\n${doublingLines.join('')}`))
            .rejects.toThrow('The recipe was not run: its YAML aliases (*name) add more than 1,000,000 characters');

    });

    test('generates the same records from a block reused by alias as from the block written out', async () => {

        const buildRecipe = (firstFields: string, reusedFields: string): string =>
            `- object: Account\n  nickname: Account_1\n  fields: ${firstFields}\n  friends:\n    - object: Contact\n      nickname: Contact_1\n      count: 2\n      fields: ${reusedFields}\n`;
        const sharedFields = "{ Description: Acme, Website: '${{ 1 + 1 }}' }";

        const recordsFromAlias = await generateRecords(buildRecipe(`&shared ${sharedFields}`, '*shared'));
        expect(recordsFromAlias).toBeArrayOfSize(3);
        expect(recordsFromAlias).toEqual(await generateRecords(buildRecipe(sharedFields, sharedFields)));

    });

});

describe('FakerJSRecipeProcessor.buildRecipeDataStructureSummary, given a recipe with very many entries (#856)', () => {

    const buildAccountEntries = (entryCount: number): { object: string, count: number }[] => Array.from({ length: entryCount }, () => ({ object: 'Account', count: 2 }));

    test('lists the first 1,000, says how many more there are, and still counts every record', () => {

        const summary = FakerJSRecipeProcessor.buildRecipeDataStructureSummary([{ object: 'Account', friends: buildAccountEntries(1500) }]);

        expect(summary.match(/Account:/g)).toHaveLength(1000);
        expect(summary).toEndWith('\n  … and 501 more, counted in the total\n\nTotal records: 3001');

    });

    test('lists all of 1,000 entries, with no such line', () => {

        const summary = FakerJSRecipeProcessor.buildRecipeDataStructureSummary(buildAccountEntries(1000));

        expect(summary.match(/Account:/g)).toHaveLength(1000);
        expect(summary).not.toContain('more, counted in the total');

    });

});
