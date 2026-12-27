describe('jestSetup/globalSetupUtc: every test runs in UTC, as CI does', () => {

    test('this worker sees UTC whatever the machine is set to', () => {

        expect(process.env.TZ).toBe('UTC');
        expect(new Date(0).getTimezoneOffset()).toBe(0);
        expect(new Date(Date.UTC(2026, 0, 1, 0, 30)).getDate()).toBe(1);

    });

});
