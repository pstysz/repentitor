module.exports = async (browser) => {
  const hideWorker = async (target) => {
    if (target.type() !== 'page') return;
    const page = await target.page();
    await page.evaluateOnNewDocument(() => {
      delete Navigator.prototype.serviceWorker;
    });
  };
  browser.on('targetcreated', hideWorker);
  for (const target of browser.targets()) await hideWorker(target);
};
