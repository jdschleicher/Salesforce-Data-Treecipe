// THE DRAWN MODEL LOADS THE MODEL BUILD, WHICH READS SETTINGS THROUGH vscode
jest.mock('vscode', () => ({}), { virtual: true });

import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';
import { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';

describe('RecipeCockpitDrawnModel (#671)', () => {

    describe('collectSelfReferenceTargets (#733)', () => {

        const FRIEND_CHOICES = [{ objectApiName: 'Contact', nickname: 'Contact_NickName' }];

        const recipeWithSelfReference = (accountOverrides: object, treeObjectOverrides: object = {}): IRecipeCockpitRecipeViewModel => ({
            objects: [{
                objectApiName: 'Account',
                recipeFilePath: '/workspace/treecipe/run/recipe.yaml',
                nickname: 'Account_NickName',
                selfReference: { friendChoices: FRIEND_CHOICES },
                ...accountOverrides
            }],
            trees: [{ treeKey: 'tree-0', objects: [{ objectApiName: 'Account', ...treeObjectOverrides }] }]
        } as unknown as IRecipeCockpitRecipeViewModel);

        test('offers the object the card lists, keyed by tree, object and nickname, with the recipe it is written in and the friends the modal lists', () => {
            const targets = RecipeCockpitDrawnModel.collectSelfReferenceTargets(recipeWithSelfReference({}));
            expect([...targets.entries()]).toEqual([[
                RecipeCockpitDrawnModel.buildSelfReferenceKey('tree-0', 'Account', 'Account_NickName'),
                { recipeFilePath: '/workspace/treecipe/run/recipe.yaml', objectApiName: 'Account', objectNickname: 'Account_NickName', hasCopy: false, friendChoices: FRIEND_CHOICES }
            ]]);
        });

        test('says the recipe holds a copy, which is what tells Edit from Set up', () => {
            const targets = RecipeCockpitDrawnModel.collectSelfReferenceTargets(recipeWithSelfReference({ selfReference: { copyNickname: 'Account_child_NickName', friendChoices: [] } }));
            expect([...targets.values()].map(target => target.hasCopy)).toEqual([true]);
        });

        test('reads the nickname of an object written once', () => {
            const targets = RecipeCockpitDrawnModel.collectSelfReferenceTargets(recipeWithSelfReference({ nickname: undefined, recipeNickname: 'Account_NickName' }));
            expect([...targets.keys()]).toEqual([RecipeCockpitDrawnModel.buildSelfReferenceKey('tree-0', 'Account', 'Account_NickName')]);
        });

        test('offers nothing for an object with no self-reference, no recipe, no nickname, or for a later occurrence\'s row', () => {
            [
                recipeWithSelfReference({ selfReference: undefined }),
                recipeWithSelfReference({ recipeFilePath: undefined }),
                recipeWithSelfReference({ nickname: undefined }),
                recipeWithSelfReference({}, { iterationNickname: 'Account_child_NickName' })
            ].forEach(recipeViewModel => expect(RecipeCockpitDrawnModel.collectSelfReferenceTargets(recipeViewModel).size).toBe(0));
        });

    });

});
