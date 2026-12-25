import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';

import { RecipeAliasExpansion } from '../RecipeAliasExpansion';

const CHECK_CPU_TIME_LIMIT_MILLISECONDS = 1000;

const findRefusalReason = (recipeYaml: string): string | undefined => RecipeAliasExpansion.findRefusalReason(yaml.load(recipeYaml), recipeYaml);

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
