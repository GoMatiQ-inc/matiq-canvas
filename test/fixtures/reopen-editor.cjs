async function reopenEditor(page, navigation = page, waitForDocument) {
 await page.reload();
 if (waitForDocument) await waitForDocument();
 // The hosted shell can still display the old navigation during a reload.
 await page.locator('button[data-page="editor"]:enabled').waitFor({state: 'attached'});
 await navigation.getByRole('button', {name: 'Editor', exact: true}).click();
 await page.locator('#page-editor').waitFor({state: 'visible'});
}

module.exports = {reopenEditor};
