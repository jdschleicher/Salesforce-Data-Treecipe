module.exports = {
    restoreMocks: true,
    preset: 'ts-jest',
    testEnvironment: 'node',
    transform: {
        '^.+\\.ts$': 'ts-jest',
        // EITHER SEPARATOR: JEST REWRITES transformIgnorePatterns FOR WINDOWS, BUT NOT A transform KEY
        '[\\\\/]node_modules[\\\\/]@faker-js[\\\\/]faker[\\\\/].+\\.js$': '<rootDir>/jestSetup/EsmPackageTransform.js'
    },
    // @faker-js/faker 10 is ES modules only (#784); every other package stays untransformed
    transformIgnorePatterns: ['/node_modules/(?!@faker-js/faker/)'],
    testPathIgnorePatterns: [
        "force-app/main/default/*",
        "force-app/test/*",
        // THE BUNDLE'S OUTPUT FOLDER ONLY: A BARE "out/*" IS A REGEX THAT ALSO SKIPPED ANY TEST WHOSE PATH HOLDS "out", SUCH AS "...Layouts.test.ts" (#746)
        "<rootDir>/out/",
        ".*MockObjectsService\\.test\\.ts$"
    ],
    // CI RUNS IN UTC; A LOCAL RUN IN ANOTHER TIME ZONE FAILED THE GOLDEN DATA SETS AND DATE TESTS (jestSetup/DESIGN.md)
    globalSetup: '<rootDir>/jestSetup/globalSetupUtc.ts',
    /*
        restoreMocks covers jest.spyOn and nothing else, and a NODE CORE module is shared by every
        suite in a worker rather than rebuilt with the module registry -- so a function written onto
        fs by assignment outlives the file that wrote it and jest has no record with which to undo
        it. setupCoreModuleIsolation puts those back. See jestSetup/CoreModuleIsolation.ts for the
        CI heap failure that behaviour produced.
    */
    setupFilesAfterEnv: ['jest-extended/all', '<rootDir>/jestSetup/setupCoreModuleIsolation.ts', '<rootDir>/jestSetup/setupRecipeCockpitLoadCacheIsolation.ts']

};
