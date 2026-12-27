const fs = require('fs');
const path = require('path');
const ts = require('typescript');

/*
    Jidoka: F5 stopped starting the Extension Development Host, twice.
    launch.json's preLaunchTask is the "watch" build task, and VS Code knows its background
    "npm: watch" half finished only through that task's problem matcher. VS Code drops a matcher
    whose pattern it rejects -- logged in the window's Tasks output, never shown -- and F5 then
    waits on a task it cannot track. c3ff0b66 gave the pattern a file group but no kind: "file",
    which VS Code rejects too. This holds every inline pattern to the checks VS Code runs
    (validateProblemPattern in vscode's problemMatcher.ts), so the next one fails here.
*/
const TASKS_FILE_PATH = path.join(__dirname, '..', '..', '..', '.vscode', 'tasks.json');

// tasks.json is JSONC: comments and trailing commas, which TypeScript's config reader accepts
function readTasksConfiguration() {
    const { config, error } = ts.parseConfigFileTextToJson(TASKS_FILE_PATH, fs.readFileSync(TASKS_FILE_PATH, 'utf8'));
    if (error) {
        throw new Error(`.vscode/tasks.json does not parse: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`);
    }
    return config;
}

function inlineProblemMatchers(task) {
    const matchers = Array.isArray(task.problemMatcher) ? task.problemMatcher : [task.problemMatcher];
    // a string names a built-in matcher such as $tsc-watch, which VS Code validates itself
    return matchers.filter(matcher => matcher && typeof matcher === 'object');
}

function problemPatternErrors(pattern) {
    const patterns = Array.isArray(pattern) ? pattern : [pattern];
    const errors = [];
    const isFileKind = patterns[0].kind === 'file';
    const has = (property) => patterns.some(element => element[property] !== undefined);

    if (patterns.slice(1).some(element => element.kind !== undefined)) {
        errors.push('kind may be set only on the first element');
    }
    if (!(has('file') && has('message'))) {
        errors.push('it must have at least a file and a message group');
    }
    if (!isFileKind && !(has('location') || has('line'))) {
        errors.push('it must either have kind: "file" or a line or location group');
    }
    return errors;
}

describe('jidoka: .vscode/tasks.json problem matchers VS Code accepts', () => {

    const { tasks } = readTasksConfiguration();
    const tasksWithInlineMatchers = tasks.filter(task => inlineProblemMatchers(task).length > 0);

    test('the npm: watch task F5 waits on has an inline matcher, so this cannot pass by finding none', () => {
        expect(tasksWithInlineMatchers.map(task => task.script)).toContain('watch');
    });

    test.each(tasksWithInlineMatchers.map(task => [task.label || `npm: ${task.script}`, task]))(
        '%s: every pattern passes VS Code\'s problem pattern checks',
        (taskName, task) => {
            inlineProblemMatchers(task).forEach(matcher => {
                expect(problemPatternErrors(matcher.pattern)).toEqual([]);
            });
        }
    );

    test('the background markers match the lines esbuild\'s watch prints', () => {
        const watchTask = tasks.find(task => task.script === 'watch');
        const { background } = inlineProblemMatchers(watchTask)[0];
        expect(background.activeOnStart).toBe(true);
        expect('[watch] build finished, watching for changes...').toMatch(new RegExp(background.endsPattern));
        expect('[watch] build started (change: "src/extension.ts")').toMatch(new RegExp(background.beginsPattern));
    });

});
