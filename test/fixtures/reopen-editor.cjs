async function openWorkspace(page, navigation, id, name, waitForDocument) {
 if (waitForDocument) await waitForDocument();
 // The hosted shell can still display the old navigation during a reload.
 await page.locator('button[data-page="'+id+'"]:enabled').waitFor({state: 'attached'});
 await navigation.getByRole('button', {name, exact: true}).click();
 await page.locator('#page-'+id).waitFor({state: 'visible'});
}

const openEditor = (page, navigation = page, waitForDocument) =>
 openWorkspace(page, navigation, 'editor', 'Editor', waitForDocument);
const openPhoto = (page, navigation = page) =>
 openWorkspace(page, navigation, 'photo', 'Photo');

async function reopenEditor(page, navigation = page, waitForDocument) {
 await page.reload();
 await openEditor(page, navigation, waitForDocument);
}

module.exports = {openEditor, openPhoto, reopenEditor};
