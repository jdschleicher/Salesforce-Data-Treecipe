import { RecipeCockpitLoadCache } from '../src/treecipe/src/RecipeCockpitService/RecipeCockpitLoadCache';

/*
    The Recipe Cockpit keeps what a load read from a file for as long as the window lives (#802), and a
    jest file is one window. Fixtures copied to a fresh temp folder per test can land on the same path,
    size, timestamps and even inode as the last test's, so a kept value would answer a test that
    expected its own read. Every test starts with nothing kept.
*/
afterEach(() => {

    RecipeCockpitLoadCache.clear();

});
