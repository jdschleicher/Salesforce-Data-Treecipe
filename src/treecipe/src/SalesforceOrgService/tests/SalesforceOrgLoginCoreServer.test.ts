import * as http from 'http';

import { WebOAuthServer } from '@salesforce/core';

import { ORG_LOGIN_TIMEOUT_MILLISECONDS, SalesforceOrgLogin } from '../SalesforceOrgLogin';

/*
    SalesforceOrgLogin closes core's local login server through a member core keeps private, and
    every other suite fakes that server. This one asks the real class, without listening on any
    port, so a core release that renames the member fails here rather than leaving a cancelled
    login holding the port.
*/
describe('@salesforce/core WebOAuthServer, as SalesforceOrgLogin reaches into it (#630)', () => {

    it('still holds its local server as webServer, with a close()', async () => {

        const oauthServer = await WebOAuthServer.create({ oauthConfig: { loginUrl: 'https://test.salesforce.com' } });
        const webServer = ( oauthServer as unknown as { webServer?: { close?: unknown } } ).webServer;

        expect(typeof webServer?.close).toBe('function');
        expect(oauthServer.getAuthorizationUrl()).toMatch(/^https:\/\/test\.salesforce\.com\/services\/oauth2\/authorize\?/);

    });

    // core 8.31.3's server ends a login after 2 minutes by itself; this extension promises 5 (#785)
    it('waits this extension\'s whole time limit for a login, not core\'s shorter one', async () => {

        const oauthServer = await WebOAuthServer.create({ oauthConfig: { loginUrl: 'https://test.salesforce.com' } });
        const webServer = ( oauthServer as unknown as { webServer: { checkOsPort: () => Promise<number>; close: () => void } } ).webServer;
        const neverListeningServer = http.createServer();
        jest.spyOn(neverListeningServer, 'listen').mockReturnValue(neverListeningServer);
        jest.spyOn(neverListeningServer, 'close');
        jest.spyOn(webServer, 'checkOsPort').mockResolvedValue(1717);
        jest.spyOn(http, 'createServer').mockReturnValue(neverListeningServer);
        jest.spyOn(WebOAuthServer, 'create').mockResolvedValue(oauthServer);
        jest.useFakeTimers();

        try {
            let loginOutcome: unknown;
            const login = SalesforceOrgLogin.authorizeWithCoreLibrary('https://test.salesforce.com', {
                openLoginPage: () => Promise.resolve(true),
                onCancellationRequested: () => undefined
            }).then(outcome => { loginOutcome = outcome; });

            await jest.advanceTimersByTimeAsync(ORG_LOGIN_TIMEOUT_MILLISECONDS - 1000);
            expect(neverListeningServer.listen).toHaveBeenCalled();
            expect(WebOAuthServer.getAuthTimeout()).toBeLessThan(ORG_LOGIN_TIMEOUT_MILLISECONDS);
            expect(loginOutcome).toBeUndefined();

            await jest.advanceTimersByTimeAsync(1000);
            await login;
            expect(loginOutcome).toEqual({ kind: 'timedOut' });
            expect(neverListeningServer.close).toHaveBeenCalled();
        } finally {
            jest.useRealTimers();
        }

    });

});
