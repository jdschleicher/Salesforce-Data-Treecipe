import { RecipeCockpitRecipeWriter } from '../RecipeWriter/RecipeCockpitRecipeWriter';
import { RecipeFakerCatalog } from '../RecipeFakerCatalog/RecipeFakerCatalog';
import { RecipeCockpitDrawnModel } from './RecipeCockpitDrawnModel';
import { RecipeCockpitFakerValueExample } from './RecipeCockpitFakerValueExample';
import {
    RecipeCockpitFakerService,
    RecipeCockpitFakerValueGeneration
} from './RecipeCockpitFakerValueGeneration';

export type RecipeCockpitFieldExampleAnswer = { exampleText: string } | { refusal: string };

export const RECIPE_COCKPIT_FIELD_EXAMPLE_NO_BACKEND_REFUSAL = 'the card\'s recipe file could not be read to tell which faker backend it was written for.';

/*
    One example value of one field, made by the card's own backend: "Test faker value" (#718) and
    every "Faker?" list (#734), the Treecipe tab's and the Treecipe Adapter's. Nothing is written to
    the recipe or an org; the run is RecipeCockpitFakerValueGeneration's temporary-folder run.
*/
export class RecipeCockpitFieldExample {

    // ONE RECORD OF A ONE-FIELD RECIPE
    static async generateFieldExample(fakerService: RecipeCockpitFakerService, objectApiName: string, fieldApiName: string,
                                      expression: string): Promise<RecipeCockpitFieldExampleAnswer> {

        const recipeBuild = RecipeCockpitRecipeWriter.buildUpdaterValueRecipe(objectApiName, 1, [
            { fieldApiName: fieldApiName, valueText: RecipeCockpitRecipeWriter.toFixedValueScalar({ value: expression, kind: 'expression' }) }
        ]);
        if ( recipeBuild.isBuilt === false ) {
            return { refusal: recipeBuild.refusal };
        }

        const generation = await RecipeCockpitFakerValueGeneration.generateObjectRecords(RecipeCockpitFakerValueGeneration.createRecipeProcessor(fakerService), fakerService,
                                                                                          objectApiName, 1, recipeBuild.recipeText, `fakerValueExample-${objectApiName}.yml`);
        if ( 'refusal' in generation ) {
            return generation;
        }

        return { exampleText: RecipeCockpitFakerValueExample.toExampleText(RecipeCockpitDrawnModel.readRecordFieldValue(generation.records[0], fieldApiName)) };

    }

    // EVERY "Faker?" EXAMPLE WAITS FOR THE ONE BEFORE IT, SO ONE RUNS AT A TIME WHICHEVER LIST ASKED
    private static catalogExampleRuns: Promise<void> = Promise.resolve();

    /*
        One catalog entry's example, queued behind any other. The expression is the catalog's, which
        ships with the extension, so the run needs no confirmation. A run whose panel is gone by its
        turn (isStillWanted false) does not run and answers nothing. A refusal is cut as an example is,
        since a backend's error can be long.
    */
    // THE BACKEND IS READ WHEN THE RUN'S TURN COMES, SO A RECIPE FILE CHANGED WHILE IT WAITED IS READ AS IT IS THEN
    static async exampleCatalogEntry(readFakerService: () => RecipeCockpitFakerService | undefined, objectApiName: string, fieldApiName: string, catalogEntryId: string,
                                     isStillWanted: () => boolean): Promise<RecipeCockpitFieldExampleAnswer | undefined> {

        const runExample = async (): Promise<RecipeCockpitFieldExampleAnswer | undefined> => {

            if ( !isStillWanted() ) {
                return undefined;
            }
            const fakerService = readFakerService();
            if ( fakerService === undefined ) {
                return { refusal: RECIPE_COCKPIT_FIELD_EXAMPLE_NO_BACKEND_REFUSAL };
            }
            const catalogEntry = RecipeFakerCatalog.findEntry(catalogEntryId);
            if ( catalogEntry === undefined ) {
                return { refusal: `"${catalogEntryId}" is not a faker function this extension lists.` };
            }

            const example = await this.generateFieldExample(fakerService, objectApiName, fieldApiName, catalogEntry.expressions[fakerService]);
            return 'refusal' in example ? { refusal: RecipeCockpitFakerValueExample.toExampleText(example.refusal) } : example;

        };

        const exampleRun = this.catalogExampleRuns.then(runExample);
        this.catalogExampleRuns = exampleRun.then(() => undefined, () => undefined);
        return await exampleRun;

    }

}
