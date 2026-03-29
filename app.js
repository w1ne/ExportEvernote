(function () {
    'use strict';

    // DOM elements
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('file-input');
    const fileList = document.getElementById('file-list');
    const fileItems = document.getElementById('file-items');
    const optionsPanel = document.getElementById('options');
    const convertBtn = document.getElementById('convert-btn');
    const progressPanel = document.getElementById('progress');
    const progressBar = document.getElementById('progress-bar');
    const progressText = document.getElementById('progress-text');
    const resultPanel = document.getElementById('result');
    const resultSummary = document.getElementById('result-summary');
    const downloadBtn = document.getElementById('download-btn');
    const resetBtn = document.getElementById('reset-btn');

    let enexFiles = [];
    let resultZip = null;

    // --- Drag & drop ---

    dropZone.addEventListener('click', () => fileInput.click());

    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('drag-over');
    });

    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('drag-over');
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('drag-over');
        addFiles(e.dataTransfer.files);
    });

    fileInput.addEventListener('change', () => {
        addFiles(fileInput.files);
        fileInput.value = '';
    });

    function addFiles(files) {
        for (const file of files) {
            if (file.name.toLowerCase().endsWith('.enex')) {
                enexFiles.push(file);
            }
        }
        renderFileList();
    }

    function renderFileList() {
        if (enexFiles.length === 0) {
            fileList.classList.add('hidden');
            optionsPanel.classList.add('hidden');
            return;
        }

        fileList.classList.remove('hidden');
        optionsPanel.classList.remove('hidden');
        fileItems.innerHTML = '';

        enexFiles.forEach((file, idx) => {
            const li = document.createElement('li');
            const nameSpan = document.createElement('span');
            nameSpan.textContent = file.name;

            const sizeSpan = document.createElement('span');
            sizeSpan.className = 'file-size';
            sizeSpan.textContent = formatSize(file.size);

            const removeBtn = document.createElement('button');
            removeBtn.className = 'remove-file';
            removeBtn.textContent = '\u00d7';
            removeBtn.addEventListener('click', () => {
                enexFiles.splice(idx, 1);
                renderFileList();
            });

            li.appendChild(nameSpan);
            li.appendChild(sizeSpan);
            li.appendChild(removeBtn);
            fileItems.appendChild(li);
        });
    }

    function formatSize(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    // --- Conversion ---

    convertBtn.addEventListener('click', startConversion);

    async function startConversion() {
        const opts = {
            frontmatter: document.getElementById('opt-frontmatter').checked,
            attachments: document.getElementById('opt-attachments').checked,
            folders: document.getElementById('opt-folders').checked,
            format: document.getElementById('opt-format').value,
        };

        dropZone.classList.add('hidden');
        fileList.classList.add('hidden');
        optionsPanel.classList.add('hidden');
        resultPanel.classList.add('hidden');
        progressPanel.classList.remove('hidden');
        progressBar.style.width = '0%';

        const zip = new JSZip();
        let totalNotes = 0;
        let totalAttachments = 0;

        for (let i = 0; i < enexFiles.length; i++) {
            const file = enexFiles[i];
            progressText.textContent = `Parsing ${file.name}...`;
            progressBar.style.width = ((i / enexFiles.length) * 50) + '%';

            const text = await file.text();
            const notes = parseEnex(text);
            const notebookName = file.name.replace(/\.enex$/i, '');

            for (let j = 0; j < notes.length; j++) {
                const note = notes[j];
                const pct = 50 + ((i / enexFiles.length) * 50) + ((j / notes.length) * (50 / enexFiles.length));
                progressBar.style.width = pct + '%';
                progressText.textContent = `Converting: ${note.title}`;

                const prefix = opts.folders ? sanitizeFilename(notebookName) + '/' : '';
                const mdFilename = prefix + sanitizeFilename(note.title) + '.md';
                const resourceDir = prefix + '_resources/';

                // Convert ENML to HTML, replacing en-media with resource references
                let html = enmlToHtml(note.content, note.resources, resourceDir, opts);

                // Convert HTML to Markdown
                let md = htmlToMarkdown(html, opts);

                // Add frontmatter
                if (opts.frontmatter) {
                    md = buildFrontmatter(note) + '\n' + md;
                }

                zip.file(mdFilename, md);
                totalNotes++;

                // Add attachments
                if (opts.attachments && note.resources.length > 0) {
                    for (const res of note.resources) {
                        if (res.data) {
                            const resFilename = resourceDir + (res.filename || res.hash + '.' + mimeToExt(res.mime));
                            zip.file(resFilename, res.data);
                            totalAttachments++;
                        }
                    }
                }
            }
        }

        progressBar.style.width = '100%';
        progressText.textContent = 'Creating zip...';

        resultZip = await zip.generateAsync({ type: 'blob' });

        progressPanel.classList.add('hidden');
        resultPanel.classList.remove('hidden');
        resultSummary.textContent = `Converted ${totalNotes} note${totalNotes !== 1 ? 's' : ''} with ${totalAttachments} attachment${totalAttachments !== 1 ? 's' : ''}.`;
    }

    // --- ENEX Parser ---

    function parseEnex(xmlString) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(xmlString, 'text/xml');
        const noteElements = doc.querySelectorAll('note');
        const notes = [];

        for (const noteEl of noteElements) {
            const note = {
                title: getText(noteEl, 'title') || 'Untitled',
                content: getText(noteEl, 'content') || '',
                created: formatEnexDate(getText(noteEl, 'created')),
                updated: formatEnexDate(getText(noteEl, 'updated')),
                tags: [],
                resources: [],
            };

            // Tags
            const tagEls = noteEl.querySelectorAll('tag');
            for (const tagEl of tagEls) {
                note.tags.push(tagEl.textContent.trim());
            }

            // Resources (attachments)
            const resEls = noteEl.querySelectorAll('resource');
            for (const resEl of resEls) {
                const dataEl = resEl.querySelector('data');
                const mimeEl = resEl.querySelector('mime');
                const fnEl = resEl.querySelector('file-name');
                const recogEl = resEl.querySelector('recognition');

                let dataBytes = null;
                let hash = '';

                if (dataEl && dataEl.textContent) {
                    const base64 = dataEl.textContent.replace(/\s/g, '');
                    dataBytes = base64ToUint8Array(base64);
                    hash = md5Hex(dataBytes);
                }

                note.resources.push({
                    data: dataBytes,
                    mime: mimeEl ? mimeEl.textContent.trim() : 'application/octet-stream',
                    filename: fnEl ? fnEl.textContent.trim() : null,
                    hash: hash,
                });
            }

            notes.push(note);
        }

        return notes;
    }

    function getText(parent, tagName) {
        const el = parent.querySelector(':scope > ' + tagName);
        return el ? el.textContent.trim() : null;
    }

    function formatEnexDate(dateStr) {
        if (!dateStr) return null;
        // Evernote dates: 20231215T143022Z
        const m = dateStr.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
        if (!m) return dateStr;
        return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
    }

    // --- ENML to HTML ---

    function enmlToHtml(enml, resources, resourceDir, opts) {
        // Strip XML declaration and DOCTYPE
        let html = enml
            .replace(/<\?xml[^?]*\?>\s*/i, '')
            .replace(/<!DOCTYPE[^>]*>\s*/i, '');

        // Replace <en-note> with <div>
        html = html.replace(/<en-note([^>]*)>/i, '<div$1>');
        html = html.replace(/<\/en-note>/i, '</div>');

        // Replace <en-todo> checkboxes (legacy Evernote format)
        html = html.replace(/<en-todo\s+checked="true"\s*\/?>/gi, '&#9745; ');
        html = html.replace(/<en-todo\s+checked="false"\s*\/?>/gi, '&#9744; ');
        html = html.replace(/<en-todo\s*\/?>/gi, '&#9744; ');

        // Replace Evernote v10 CSS-based checkboxes
        // <ul style="--en-todo:true;"><li style="--en-checked:true;"> → checked
        // <li style="--en-checked:false;"> → unchecked
        html = html.replace(/<li\s+style="--en-checked:\s*true\s*;?\s*">/gi, '<li>&#9745; ');
        html = html.replace(/<li\s+style="--en-checked:\s*false\s*;?\s*">/gi, '<li>&#9744; ');

        // Remove the --en-todo style from <ul> to make it a normal list
        html = html.replace(/style="--en-todo:\s*true\s*;?\s*"/gi, '');

        // Replace <en-media> with <img> or <a>
        html = html.replace(/<en-media[^>]*>/gi, function (match) {
            const hashMatch = match.match(/hash="([^"]+)"/);
            const typeMatch = match.match(/type="([^"]+)"/);

            if (!hashMatch) return '';

            const hash = hashMatch[1];
            const mime = typeMatch ? typeMatch[1] : '';
            const res = resources.find(r => r.hash === hash);

            if (!res) return '';

            const filename = res.filename || hash + '.' + mimeToExt(mime);
            const path = opts.attachments ? resourceDir + filename : filename;

            if (mime.startsWith('image/')) {
                return `<img src="${path}" alt="${filename}">`;
            } else {
                return `<a href="${path}">${filename}</a>`;
            }
        });

        return html;
    }

    // --- HTML to Markdown ---

    function htmlToMarkdown(html, opts) {
        const turndownService = new TurndownService({
            headingStyle: 'atx',
            codeBlockStyle: 'fenced',
            bulletListMarker: '-',
            emDelimiter: '*',
        });

        // Handle checkboxes — replace unicode ballot box chars in list items
        turndownService.addRule('checkbox-checked', {
            filter: function (node) {
                return node.nodeName === 'LI' && node.textContent.includes('\u2611');
            },
            replacement: function (content) {
                return '- [x] ' + content.replace(/\u2611\s*/g, '').trim() + '\n';
            },
        });

        turndownService.addRule('checkbox-unchecked', {
            filter: function (node) {
                return node.nodeName === 'LI' && node.textContent.includes('\u2610');
            },
            replacement: function (content) {
                return '- [ ] ' + content.replace(/\u2610\s*/g, '').trim() + '\n';
            },
        });

        let md = turndownService.turndown(html);

        // Clean up excessive blank lines
        md = md.replace(/\n{3,}/g, '\n\n');

        // Convert links to wiki-links for Obsidian format
        if (opts.format === 'obsidian') {
            md = md.replace(/\[([^\]]+)\]\(evernote:\/\/[^)]+\)/g, '[[$1]]');
        }

        return md.trim() + '\n';
    }

    // --- Frontmatter ---

    function buildFrontmatter(note) {
        let fm = '---\n';
        fm += `title: "${note.title.replace(/"/g, '\\"')}"\n`;
        if (note.created) fm += `created: ${note.created}\n`;
        if (note.updated) fm += `updated: ${note.updated}\n`;
        if (note.tags.length > 0) {
            fm += 'tags:\n';
            for (const tag of note.tags) {
                fm += `  - "${tag.replace(/"/g, '\\"')}"\n`;
            }
        }
        fm += '---\n';
        return fm;
    }

    // --- Utilities ---

    function sanitizeFilename(name) {
        return name
            .replace(/[<>:"/\\|?*]/g, '_')
            .replace(/\s+/g, ' ')
            .trim()
            .substring(0, 200);
    }

    function mimeToExt(mime) {
        const map = {
            'image/png': 'png',
            'image/jpeg': 'jpg',
            'image/gif': 'gif',
            'image/svg+xml': 'svg',
            'image/webp': 'webp',
            'image/bmp': 'bmp',
            'application/pdf': 'pdf',
            'audio/mpeg': 'mp3',
            'audio/wav': 'wav',
            'audio/ogg': 'ogg',
            'audio/amr': 'amr',
            'video/mp4': 'mp4',
            'text/plain': 'txt',
            'text/html': 'html',
            'application/msword': 'doc',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
            'application/vnd.ms-excel': 'xls',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
        };
        return map[mime] || 'bin';
    }

    function base64ToUint8Array(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    // Simple MD5 implementation for hashing resource data (to match en-media hash attributes)
    function md5Hex(uint8Array) {
        // Minimal MD5 - we need this to match resource hashes in ENML
        // Based on Joseph Myers' implementation
        function md5cycle(x, k) {
            var a = x[0], b = x[1], c = x[2], d = x[3];
            a = ff(a, b, c, d, k[0], 7, -680876936);
            d = ff(d, a, b, c, k[1], 12, -389564586);
            c = ff(c, d, a, b, k[2], 17, 606105819);
            b = ff(b, c, d, a, k[3], 22, -1044525330);
            a = ff(a, b, c, d, k[4], 7, -176418897);
            d = ff(d, a, b, c, k[5], 12, 1200080426);
            c = ff(c, d, a, b, k[6], 17, -1473231341);
            b = ff(b, c, d, a, k[7], 22, -45705983);
            a = ff(a, b, c, d, k[8], 7, 1770035416);
            d = ff(d, a, b, c, k[9], 12, -1958414417);
            c = ff(c, d, a, b, k[10], 17, -42063);
            b = ff(b, c, d, a, k[11], 22, -1990404162);
            a = ff(a, b, c, d, k[12], 7, 1804603682);
            d = ff(d, a, b, c, k[13], 12, -40341101);
            c = ff(c, d, a, b, k[14], 17, -1502002290);
            b = ff(b, c, d, a, k[15], 22, 1236535329);
            a = gg(a, b, c, d, k[1], 5, -165796510);
            d = gg(d, a, b, c, k[6], 9, -1069501632);
            c = gg(c, d, a, b, k[11], 14, 643717713);
            b = gg(b, c, d, a, k[0], 20, -373897302);
            a = gg(a, b, c, d, k[5], 5, -701558691);
            d = gg(d, a, b, c, k[10], 9, 38016083);
            c = gg(c, d, a, b, k[15], 14, -660478335);
            b = gg(b, c, d, a, k[4], 20, -405537848);
            a = gg(a, b, c, d, k[9], 5, 568446438);
            d = gg(d, a, b, c, k[14], 9, -1019803690);
            c = gg(c, d, a, b, k[3], 14, -187363961);
            b = gg(b, c, d, a, k[8], 20, 1163531501);
            a = gg(a, b, c, d, k[13], 5, -1444681467);
            d = gg(d, a, b, c, k[2], 9, -51403784);
            c = gg(c, d, a, b, k[7], 14, 1735328473);
            b = gg(b, c, d, a, k[12], 20, -1926607734);
            a = hh(a, b, c, d, k[5], 4, -378558);
            d = hh(d, a, b, c, k[8], 11, -2022574463);
            c = hh(c, d, a, b, k[11], 16, 1839030562);
            b = hh(b, c, d, a, k[14], 23, -35309556);
            a = hh(a, b, c, d, k[1], 4, -1530992060);
            d = hh(d, a, b, c, k[4], 11, 1272893353);
            c = hh(c, d, a, b, k[7], 16, -155497632);
            b = hh(b, c, d, a, k[10], 23, -1094730640);
            a = hh(a, b, c, d, k[13], 4, 681279174);
            d = hh(d, a, b, c, k[0], 11, -358537222);
            c = hh(c, d, a, b, k[3], 16, -722521979);
            b = hh(b, c, d, a, k[6], 23, 76029189);
            a = hh(a, b, c, d, k[9], 4, -640364487);
            d = hh(d, a, b, c, k[12], 11, -421815835);
            c = hh(c, d, a, b, k[15], 16, 530742520);
            b = hh(b, c, d, a, k[2], 23, -995338651);
            a = ii(a, b, c, d, k[0], 6, -198630844);
            d = ii(d, a, b, c, k[7], 10, 1126891415);
            c = ii(c, d, a, b, k[14], 15, -1416354905);
            b = ii(b, c, d, a, k[5], 21, -57434055);
            a = ii(a, b, c, d, k[12], 6, 1700485571);
            d = ii(d, a, b, c, k[3], 10, -1894986606);
            c = ii(c, d, a, b, k[10], 15, -1051523);
            b = ii(b, c, d, a, k[1], 21, -2054922799);
            a = ii(a, b, c, d, k[8], 6, 1873313359);
            d = ii(d, a, b, c, k[15], 10, -30611744);
            c = ii(c, d, a, b, k[6], 15, -1560198380);
            b = ii(b, c, d, a, k[13], 21, 1309151649);
            a = ii(a, b, c, d, k[4], 6, -145523070);
            d = ii(d, a, b, c, k[11], 10, -1120210379);
            c = ii(c, d, a, b, k[2], 15, 718787259);
            b = ii(b, c, d, a, k[9], 21, -343485551);
            x[0] = add32(a, x[0]);
            x[1] = add32(b, x[1]);
            x[2] = add32(c, x[2]);
            x[3] = add32(d, x[3]);
        }

        function cmn(q, a, b, x, s, t) {
            a = add32(add32(a, q), add32(x, t));
            return add32((a << s) | (a >>> (32 - s)), b);
        }

        function ff(a, b, c, d, x, s, t) { return cmn((b & c) | ((~b) & d), a, b, x, s, t); }
        function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & (~d)), a, b, x, s, t); }
        function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
        function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | (~d)), a, b, x, s, t); }

        function add32(a, b) {
            return (a + b) & 0xFFFFFFFF;
        }

        function md5blks(data) {
            var n = data.length;
            var md5blksArr = [];
            for (var i = 0; i < 64; i++) md5blksArr[i] = 0;
            for (var i = 0; i < n; i++) {
                md5blksArr[i >> 2] |= data[i] << ((i % 4) << 3);
            }
            return md5blksArr;
        }

        var n = uint8Array.length;
        // Padding
        var tail = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        var i;
        for (i = 0; i < n; i++) {
            tail[i >> 2] |= uint8Array[i] << ((i % 4) << 3);
        }

        // For proper MD5, we need to process in 64-byte blocks
        var state = [1732584193, -271733879, -1732584194, 271733878];
        var length = n;
        var nBlocks = ((length + 8) >> 6) + 1;
        var totalBlocks = nBlocks * 16;
        var blocks = new Array(totalBlocks);
        for (i = 0; i < totalBlocks; i++) blocks[i] = 0;
        for (i = 0; i < length; i++) {
            blocks[i >> 2] |= uint8Array[i] << ((i % 4) << 3);
        }
        blocks[i >> 2] |= 0x80 << ((i % 4) << 3);
        blocks[totalBlocks - 2] = length * 8;
        blocks[totalBlocks - 1] = 0;

        for (i = 0; i < totalBlocks; i += 16) {
            md5cycle(state, blocks.slice(i, i + 16));
        }

        var hex = '';
        for (i = 0; i < 4; i++) {
            for (var j = 0; j < 4; j++) {
                var byte = (state[i] >> (j * 8)) & 0xFF;
                hex += (byte < 16 ? '0' : '') + byte.toString(16);
            }
        }
        return hex;
    }

    // --- Download ---

    downloadBtn.addEventListener('click', () => {
        if (!resultZip) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(resultZip);
        a.download = 'evernote-export.zip';
        a.click();
        URL.revokeObjectURL(a.href);
    });

    // --- Reset ---

    resetBtn.addEventListener('click', () => {
        enexFiles = [];
        resultZip = null;
        fileItems.innerHTML = '';
        resultPanel.classList.add('hidden');
        progressPanel.classList.add('hidden');
        dropZone.classList.remove('hidden');
        fileList.classList.add('hidden');
        optionsPanel.classList.add('hidden');
    });

})();
