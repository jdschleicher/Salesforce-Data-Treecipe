/*
    What holds a button disabled while the host runs something (#657): one run per kind per window.
    Each is set by the click that starts its run and cleared by the host's state message for it, and
    each outlives a model, since the host reloads the run before it says a run ended. The kind's
    own module reads and writes its lock; the Target Org Manager and the tree insert read them all.
*/
export const runLocks = {
    // THE TREE WHOSE INSERT IS RUNNING; A DATA SET ROW'S Insert… (#541) HOLDS '' HERE AND ITS DATA SET BELOW
    insertRunningTreeKey: null as string | null,
    insertRunningDatasetFolderName: null as string | null,
    // "Wire to…" / "Wire TODO lookups" (#151) AND EVERY OTHER RECIPE WRITE, "Set up self-reference" (#733) INCLUDED
    isWireLookupRunning: false,
    // "+ New scratch org" (#200): HOLDS THE PICKER AND EVERY INSERT DISABLED; HOW IT ENDED IS A NOTIFICATION'S (#301)
    isScratchOrgRunning: false,
    // THE LOGIN (#630) SHARES THE SCRATCH ORG RUN'S LOCK, AND ONLY ITS OWN BUTTON SAYS IT IS RUNNING
    isOrgAuthorizeRunning: false,
    // "Assign permission sets to me…" (#274, #302): HOLDS THE PICKER, EVERY INSERT AND EVERY ASSIGN BUTTON DISABLED
    isPermissionSetAssignRunning: false,
    // THE TROUBLESHOOTING TAB'S RETRIEVES (#326, #382) AND DEPLOYS (#346); THE KEY NAMES THE CARD AND THE KIND CLICKED
    isMetadataRetrieveRunning: false,
    metadataRetrieveRunningKey: null as string | null,
    isMetadataDeployRunning: false,
    metadataDeployRunningKey: null as string | null,
    // THE QUERY TAB'S RUN (#367)
    isTreeQueryRunning: false,
    // THE BRANCHES TAB'S RECORD COUNT (#766)
    isBranchHeatRunning: false,
    // A BRANCH'S FIELD COUNT (#769): THE TREE IT RUNS FOR; IT SHARES THE RECORD COUNT'S ONE RUN PER WINDOW
    branchFieldHeatRunningTreeKey: null as string | null,
    // THE TREECIPE ADAPTER'S RUN (#416): THE CARD CLICKED, AND WHICH RUN -- 'load', 'generate' (#417), 'update', 'restore', 'retrieve', 'apply', 'prepareChild', 'generateNew', 'insertNew' (#725), 'testRunNew', 'deleteTestNew' (#860)
    updaterLoadRunningTreeKey: null as string | null,
    updaterRunKind: '',
    // THE OBJECT WHOSE "Generate records" (#722), "Insert records" (#725), "Test run" OR "Delete test records" (#860) IS RUNNING, SO ONLY ITS BUTTON SAYS SO
    updaterNewRecordsObjectApiName: '',
    // THE NEW CHILD WHOSE "Add to data set" (#447) IS RETRIEVING: PARENT, CHILD AND LOOKUP
    adapterChildPreparingKey: '',
    // THE SNAPSHOT A RESTORE (#419) WAS ASKED FOR, SO ONLY ITS BUTTON SAYS "Restoring…"
    updaterRestoringSnapshotName: '',
    // "Open in browser" (#279)
    isOrgOpenRunning: false
};
