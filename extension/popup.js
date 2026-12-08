const open = (h) => chrome.tabs.create({ url: 'https://ziadjksi-creator.github.io/tubepulse/' + h });
document.getElementById('go').onclick = () => { const q = document.getElementById('q').value.trim(); if (q) open('#keywords/' + encodeURIComponent(q)); };
document.getElementById('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('go').click(); });
