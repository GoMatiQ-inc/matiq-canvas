async function openEditor(page, navigation = page, waitForDocument) {
 if (waitForDocument) await waitForDocument();
 // The hosted shell can still display the old navigation during a reload.
 await page.locator('button[data-page="editor"]:enabled').waitFor({state: 'attached'});
 await navigation.getByRole('button', {name: 'Editor', exact: true}).click();
 await page.locator('#page-editor').waitFor({state: 'visible'});
}

async function reopenEditor(page, navigation = page, waitForDocument) {
 await page.reload();
 await openEditor(page, navigation, waitForDocument);
}

module.exports = {openEditor, reopenEditor};
