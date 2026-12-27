import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';

import { RecipeAliasExpansion } from '../RecipeAliasExpansion';

const CHECK_CPU_TIME_LIMIT_MILLISECONDS = 1000;

const findRefusalReason = (recipeYaml: string): string | undefined => RecipeAliasExpansion.findRefusalReason(yaml.load(recipeYaml), recipeYaml);

function doesLoad(recipeYaml: string): boolean {
    try {
        yaml.load(recipeYaml);
        return true;
    } catch {
        return false;
    }
}

function buildDoublingFriendsRecipe(levelCount: number): string {
    const doublingLines = Array.from({ length: levelCount }, (_, levelIndex) =>
        `- &level${levelIndex + 1} { object: Contact, friends: [*level${levelIndex}, *level${levelIndex}] }`);
    return `- &level0 { object: Contact }\n${doublingLines.join('\n')}\n`;
}

function buildDoublingFieldValueRecipe(levelCount: number): string {
    const doublingLines = Array.from({ length: levelCount }, (_, levelIndex) =>
        `    Level${levelIndex + 1}__c: &level${levelIndex + 1} [*level${levelIndex}, *level${levelIndex}]`);
    return `- object: Account\n  fields:\n    Level0__c: &level0 [1, 1]\n${doublingLines.join('\n')}\n`;
}

function buildRepeatedTextRecipe(textLength: number, aliasCount: number): string {
    return `- object: Account\n  fields:\n    Name: &text ${'x'.repeat(textLength)}\n    Copies__c: [${Array(aliasCount).fill('*text').join(', ')}]\n`;
}

// 100 LEVELS IS js-yaml's LIMIT IN THE FILE, SO DEPTH PAST IT IS REACHED BY CHAINING ONE ALIAS TO THE NEXT
function buildChainedFriendsRecipe(linkCount: number): string {
    const chainLines = Array.from({ length: linkCount }, (_, linkIndex) => `- &link${linkIndex + 1} { object: Contact, friends: [*link${linkIndex}] }`);
    return `- &link0 { object: Contact }\n${chainLines.join('\n')}\n`;
}

function buildChainedFieldValueRecipe(linkCount: number): string {
    const chainLines = Array.from({ length: linkCount }, (_, linkIndex) => `    Link${linkIndex + 1}__c: &link${linkIndex + 1} [*link${linkIndex}]`);
    return `- object: Account\n  fields:\n    Link0__c: &link0 [1]\n${chainLines.join('\n')}\n`;
}

// js-yaml TURNS THE LIST USED AS A KEY INTO SHORT TEXT, SO THE BLOCKS ANCHORED IN IT ARE MET ONLY THROUGH THE LAST ALIAS
function buildChainAnchoredInAKeyRecipe(linkCount: number): string {
    const links = Array.from({ length: linkCount }, (_, linkIndex) => `&link${linkIndex + 1} { object: Contact, friends: [*link${linkIndex}] }`);
    return `- ? [&link0 { object: Contact }, ${links.join(', ')}]\n  : 1\n- *link${linkCount}\n`;
}

// WHOLE NUMBER KEYS ARE LISTED LOWEST FIRST WHATEVER THE FILE'S ORDER, SO THE DEEPEST LINK IS MET FIRST
function buildChainInReverseKeyOrderRecipe(linkCount: number): string {
    const chainLines = Array.from({ length: linkCount }, (_, linkIndex) => `    ${linkCount - linkIndex}: &link${linkIndex + 1} [*link${linkIndex}]`);
    return `- object: Account\n  fields:\n    ${linkCount + 1}: &link0 [1]\n${chainLines.join('\n')}\n`;
}

const listRecipeFilePaths = (folderPath: string): string[] => fs.readdirSync(folderPath, { recursive: true, encoding: 'utf8' })
    .filter(relativePath => relativePath.endsWith('.yml') || relativePath.endsWith('.yaml'))
    .map(relativePath => path.join(folderPath, relativePath));

describe('RecipeAliasExpansion.findRefusalReason (#856)', () => {

    test.each([
        ['aliases doubling under friends:', buildDoublingFriendsRecipe(60)],
        ['aliases doubling in a field value', buildDoublingFieldValueRecipe(60)],
        ['aliases doubling past what a number can hold', buildDoublingFriendsRecipe(2000)],
        ['one long text repeated by thousands of aliases', buildRepeatedTextRecipe(100000, 20000)],
        ['a friend that contains itself', '- &account { object: Account, friends: [*account, *account] }\n'],
        ['a field value that contains itself', '- object: Account\n  fields:\n    Name: &name [*name]\n']
    ])('refuses %s, in time', (_attack, recipeYaml) => {

        const loadedRecipe = yaml.load(recipeYaml);
        const startedAt = process.cpuUsage();
        const refusalReason = RecipeAliasExpansion.findRefusalReason(loadedRecipe, recipeYaml);
        const { user, system } = process.cpuUsage(startedAt);

        expect(refusalReason).toBe('its YAML aliases (*name) add more than 1,000,000 characters when written out in full.'
            + ' Replace some aliases with the text they stand for, or remove them, and run again.');
        expect(( user + system ) / 1000).toBeLessThan(CHECK_CPU_TIME_LIMIT_MILLISECONDS);

    });

    test.each([
        ['under friends:', buildChainedFriendsRecipe(60)],
        ['in a field value', buildChainedFieldValueRecipe(110)],
        ['with its anchors hidden in a key', buildChainAnchoredInAKeyRecipe(300)],
        ['met from its deepest link, far past what the stack holds', buildChainInReverseKeyOrderRecipe(20000)]
    ])('refuses a short recipe whose aliases chain past the depth limit %s', (_case, recipeYaml) => {

        expect(findRefusalReason(recipeYaml)).toBe('its YAML aliases (*name) nest blocks more than 100 levels deep when written out in full.'
            + ' Replace some aliases with the text they stand for, or remove them, and run again.');

    });

    test('allows aliases that chain up to the depth limit', () => {

        // A LIST, THEN A MAP AND A LIST FOR EACH LINK, AND THE LAST MAP: 100 LEVELS AT 49 LINKS
        expect(findRefusalReason(buildChainedFriendsRecipe(49))).toBeUndefined();
        expect(findRefusalReason(buildChainedFriendsRecipe(50))).toContain('more than 100 levels deep');

    });

    test('allows the deepest nesting js-yaml loads from a file with no aliases', () => {

        const buildNestedLists = (levelCount: number): string => `${'['.repeat(levelCount)}${']'.repeat(levelCount)}`;
        const buildNestedMaps = (levelCount: number): string => `${'{a: '.repeat(levelCount)}${'}'.repeat(levelCount)}`;
        [buildNestedLists, buildNestedMaps].forEach(buildNested => {
            let deepestLoadedLevelCount = 1;
            while ( doesLoad(buildNested(deepestLoadedLevelCount + 1)) ) {
                deepestLoadedLevelCount++;
            }
            expect(deepestLoadedLevelCount).toBeGreaterThan(90);
            expect(findRefusalReason(buildNested(deepestLoadedLevelCount))).toBeUndefined();
        });

    });

    test('allows aliases that add just under the limit, and refuses just over it', () => {

        // EACH ALIAS ADDS THE 1,000 CHARACTERS OF THE TEXT, LESS THE 7 OF "*text, "
        expect(findRefusalReason(buildRepeatedTextRecipe(1000, 1000))).toBeUndefined();
        expect(findRefusalReason(buildRepeatedTextRecipe(1000, 1020))).toBeDefined();

    });

    test('allows a recipe that reuses a few blocks by alias', () => {

        expect(findRefusalReason('- object: Account\n  fields: &shared\n    Name: Acme\n- object: Contact\n  fields: *shared\n  friends:\n    - { object: Case, fields: *shared }\n'))
            .toBeUndefined();

    });

    test('allows a recipe larger than the limit that has no aliases', () => {

        const recipeYaml = Array.from({ length: 30000 }, (_, accountIndex) => `- object: Account\n  nickname: Account_${accountIndex}\n  fields:\n    Name: Acme\n`).join('');
        expect(recipeYaml.length).toBeGreaterThan(RecipeAliasExpansion.MAXIMUM_CHARACTERS_ADDED_BY_ALIASES);
        expect(findRefusalReason(recipeYaml)).toBeUndefined();

    });

    test.each([['an empty file', ''], ['a file of comments', '# nothing here\n'], ['text alone', 'Account'], ['a !!binary value', '- fields: { Body: !!binary aGVsbG8= }\n']])('allows %s', (_case, recipeYaml) => {

        expect(findRefusalReason(recipeYaml)).toBeUndefined();

    });

    test('allows every recipe Generate Treecipe writes for the test metadata', () => {

        const recipeFilePaths = listRecipeFilePaths(path.join(__dirname, '..', '..', 'ExtensionCommandService', 'tests', 'golden'));
        expect(recipeFilePaths.length).toBeGreaterThan(0);
        recipeFilePaths.forEach(recipeFilePath => expect(findRefusalReason(fs.readFileSync(recipeFilePath, 'utf8'))).toBeUndefined());

    });

    test('imports nothing', () => {

        expect(fs.readFileSync(path.join(__dirname, '..', 'RecipeAliasExpansion.ts'), 'utf8')).not.toMatch(/^\s*import\s|require\(/m);

    });

});
