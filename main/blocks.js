/* ============================================================
   BLOCKS SYSTEM (Markdown only)
============================================================ */
var BLOCKS = [
    { id: 'Heading 1', name: 'Heading 1', icon: 'fa-heading', shortcut: '1', content: '# ' },
     { id: 'h1', name: 'h1', icon: 'fa-heading', shortcut: '1', content: '<h1> ', wrap: '</h1>'  },
    { id: 'h2', name: 'Heading 2', icon: 'fa-heading', shortcut: '2', content: '## ' },
    { id: 'h3', name: 'Heading 3', icon: 'fa-heading', shortcut: '3', content: '### ' },
    { id: 'bold', name: 'Bold', icon: 'fa-bold', shortcut: 'b', content: '**', wrap: '**' },
    { id: 'italic', name: 'Italic', icon: 'fa-italic', shortcut: 'i', content: '*', wrap: '*' },
    { id: 'strike', name: 'Strikethrough', icon: 'fa-strikethrough', shortcut: 's', content: '~~', wrap: '~~' },
    { id: 'code', name: 'Inline Code', icon: 'fa-code', shortcut: '`', content: '`', wrap: '`' },
    { id: 'codeblock', name: 'Code Block', icon: 'fa-terminal', shortcut: 'c', content: '```\n', wrap: '```' },
    { id: 'link', name: 'Link', icon: 'fa-link', shortcut: 'l', content: '[', wrap: '](url)' },
    { id: 'image', name: 'Image', icon: 'fa-image', shortcut: 'm', content: '![', wrap: '](url)' },
    { id: 'quote', name: 'Quote', icon: 'fa-quote-left', shortcut: 'q', content: '> ' },
    { id: 'list', name: 'Bullet List', icon: 'fa-list', shortcut: 'u', content: '- ' },
    { id: 'olist', name: 'Numbered List', icon: 'fa-list-ol', shortcut: 'o', content: '1. ' },
    { id: 'check', name: 'Checkbox', icon: 'fa-square-check', shortcut: 'x', content: '- [ ] ' },
    { id: 'table', name: 'Table', icon: 'fa-table', shortcut: 't', content: '| Col1 | Col2 |\n| --- | --- |\n| cell | cell |' },
    { id: 'hr', name: 'Divider', icon: 'fa-minus', shortcut: '-', content: '\n---\n' },
    { id: 'highlight', name: 'Highlight', icon: 'fa-highlighter', shortcut: 'h', content: '==', wrap: '==' }
];

var blocksPopupActive = false;
var blocksSelectedIndex = 0;
var blocksQuery = '';
var blocksTriggerPos = null;

var linksPopupActive = false;
var linksSelectedIndex = 0;
var linksQuery = '';
var linksTriggerPos = null;

function showBlocksPopup(pos) {
    blocksTriggerPos = pos;
    blocksQuery = '';
    blocksSelectedIndex = 0;
    renderBlocksList();
    var popup = document.getElementById('blocks-popup');
    
    var editor = document.getElementById('raw-editor');
    var editorRect = editor.getBoundingClientRect();
    
    var left = editorRect.left + (editorRect.width / 2) - 140;
    var top = editorRect.top + (editorRect.height / 2) - 100;
    
    left = Math.max(10, Math.min(left, window.innerWidth - 290));
    top = Math.max(10, Math.min(top, window.innerHeight - 250));
    
    popup.style.top = top + 'px';
    popup.style.left = left + 'px';
    popup.classList.add('open');
    blocksPopupActive = true;
    document.getElementById('blocks-search').value = '';
    document.getElementById('blocks-search').focus();
}

function hideBlocksPopup() {
    document.getElementById('blocks-popup').classList.remove('open');
    blocksPopupActive = false;
    document.getElementById('raw-editor').focus();
}

function renderBlocksList() {
    var list = document.getElementById('blocks-list');
    var filtered = BLOCKS.filter(function(b) {
        return b.name.toLowerCase().includes(blocksQuery.toLowerCase()) || 
               b.id.includes(blocksQuery.toLowerCase()) ||
               (b.shortcut && b.shortcut.includes(blocksQuery.toLowerCase()));
    });
    
    if (filtered.length === 0) {
        list.innerHTML = '<div style="padding:10px;text-align:center;color:var(--text3);font-size:0.8rem">No blocks found</div>';
        return;
    }
    
    list.innerHTML = filtered.map(function(b, i) {
        return '<div class="block-item' + (i === blocksSelectedIndex ? ' active' : '') + '" data-block="' + b.id + '">'
            + '<i class="fa-solid ' + b.icon + '"></i>'
            + '<span class="block-name">' + b.name + '</span>'
            + '<kbd class="block-shortcut">' + b.shortcut + '</kbd>'
            + '</div>';
    }).join('');
    
    // Scroll selected item into view
    list.querySelectorAll('.block-item').forEach(function(el) {
        el.addEventListener('click', function() {
            insertBlock(el.dataset.block);
        });
    });
    
    // Scroll active item into view with small delay to ensure rendering
    setTimeout(function() {
        var activeItem = list.querySelector('.block-item.active');
        if (activeItem) {
            activeItem.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
    }, 10);
}

function insertBlock(blockId) {
    var ta = document.getElementById('raw-editor');
    var block = BLOCKS.find(function(b) { return b.id === blockId; });
    if (!block || !blockId) {
        console.log('Block not found:', blockId);
        return;
    }
    
    var text = ta.value;
    var start = ta.selectionStart;
    var end = ta.selectionEnd;
    var selectedText = text.substring(start, end);
    
    var insertText;
    var newCursorPos;
    
    if (selectedText && block.wrap) {
        // Wrap selected text
        insertText = block.content + selectedText + block.wrap;
        newCursorPos = start + insertText.length;
    } else if (block.wrap) {
        // No selection - insert content + wrap with cursor in middle
        insertText = block.content + block.wrap;
        newCursorPos = start + block.content.length;
    } else {
        // No wrap - just insert content
        insertText = block.content;
        newCursorPos = start + insertText.length;
    }
    
    ta.value = text.substring(0, start) + insertText + text.substring(end);
    ta.setSelectionRange(newCursorPos, newCursorPos);
    ta.focus();
    
    hideBlocksPopup();
    if (typeof triggerAutoSave === 'function') triggerAutoSave();
}

/* ============================================================
   INTERNAL LINKS POPUP
============================================================ */
function showLinksPopup(pos, query) {
    linksTriggerPos = pos;
    linksQuery = query || '';
    linksSelectedIndex = 0;
    renderLinksList();
    var popup = document.getElementById('links-popup');
    
    var editor = document.getElementById('raw-editor');
    var editorRect = editor.getBoundingClientRect();
    
    var left = editorRect.left + (editorRect.width / 2) - 150;
    var top = editorRect.top + (editorRect.height / 2) - 100;
    
    left = Math.max(10, Math.min(left, window.innerWidth - 310));
    top = Math.max(10, Math.min(top, window.innerHeight - 250));
    
    popup.style.top = top + 'px';
    popup.style.left = left + 'px';
    popup.classList.add('open');
    linksPopupActive = true;
    document.getElementById('links-search').value = linksQuery;
    document.getElementById('links-search').focus();
}

function hideLinksPopup() {
    document.getElementById('links-popup').classList.remove('open');
    linksPopupActive = false;
    document.getElementById('raw-editor').focus();
}

function renderLinksList() {
    var list = document.getElementById('links-list');
    var filtered = notes.filter(function(n) {
        var title = n.title || 'Untitled';
        return title.toLowerCase().includes(linksQuery.toLowerCase());
    });
    
    if (filtered.length === 0) {
        list.innerHTML = '<div style="padding:10px;text-align:center;color:var(--text3);font-size:0.8rem">No notes found</div>';
        return;
    }
    
    list.innerHTML = filtered.slice(0, 10).map(function(n, i) {
        var folderPath = '';
        if (n.folderId) {
            var f = folders.find(function(fld) { return fld.id === n.folderId; });
            if (f) folderPath = f.name;
        }
        return '<div class="link-item' + (i === linksSelectedIndex ? ' active' : '') + '" data-noteid="' + n.id + '" data-title="' + escH(n.title || 'Untitled') + '">'
            + '<i class="fa-solid fa-file-lines"></i>'
            + '<span>' + escH(n.title || 'Untitled') + '</span>'
            + (folderPath ? '<span class="folder-path">' + escH(folderPath) + '</span>' : '')
            + '</div>';
    }).join('');
    
    list.querySelectorAll('.link-item').forEach(function(el) {
        el.addEventListener('click', function() {
            insertLink(el.dataset.noteid, el.dataset.title);
        });
    });
    
    // Scroll active item into view with small delay
    setTimeout(function() {
        var activeItem = list.querySelector('.link-item.active');
        if (activeItem) {
            activeItem.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
    }, 10);
}

function insertLink(noteId, noteTitle) {
    var ta = document.getElementById('raw-editor');
    var cursorPos = ta.selectionStart;
    var text = ta.value;
    
    var before = text.substring(0, cursorPos);
    var after = text.substring(cursorPos);
    
    // Find and remove [[ trigger if exists
    var lastBracket = before.lastIndexOf('[[');
    var beforeText;
    if (lastBracket >= 0) {
        beforeText = text.substring(0, lastBracket);
    } else {
        beforeText = before;
    }
    
    var linkText = '[[' + noteTitle + ']]';
    ta.value = beforeText + linkText + after;
    var newPos = beforeText.length + linkText.length;
    ta.setSelectionRange(newPos, newPos);
    ta.focus();
    
    hideLinksPopup();
    if (typeof triggerAutoSave === 'function') triggerAutoSave();
}

/* ============================================================
   BLOCKS & LINKS EVENT HANDLERS
============================================================ */
function initBlocksAndLinks(rawEditor) {
    // Handle blocks popup navigation
    rawEditor.addEventListener('keydown', function (e) {
        if (blocksPopupActive) {
            var filtered = BLOCKS.filter(function(b) {
                return b.name.toLowerCase().includes(blocksQuery.toLowerCase()) ||
                       b.id.includes(blocksQuery.toLowerCase()) ||
                       (b.shortcut && b.shortcut.includes(blocksQuery.toLowerCase()));
            });
            
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                blocksSelectedIndex = (blocksSelectedIndex + 1) % filtered.length;
                renderBlocksList();
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                blocksSelectedIndex = (blocksSelectedIndex - 1 + filtered.length) % filtered.length;
                renderBlocksList();
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                if (filtered[blocksSelectedIndex]) {
                    insertBlock(filtered[blocksSelectedIndex].id);
                }
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                hideBlocksPopup();
                return;
            }
            // Keyboard shortcut for blocks
            if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                var shortcutMatch = BLOCKS.find(function(b) { 
                    return b.shortcut === e.key.toLowerCase(); 
                });
                if (shortcutMatch) {
                    e.preventDefault();
                    insertBlock(shortcutMatch.id);
                    return;
                }
            }
        }
        
        if (linksPopupActive) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                var linkedNotes = notes.filter(function(n) {
                    var title = n.title || 'Untitled';
                    return title.toLowerCase().includes(linksQuery.toLowerCase());
                }).slice(0, 10);
                linksSelectedIndex = (linksSelectedIndex + 1) % linkedNotes.length;
                renderLinksList();
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                var linkedNotes = notes.filter(function(n) {
                    var title = n.title || 'Untitled';
                    return title.toLowerCase().includes(linksQuery.toLowerCase());
                }).slice(0, 10);
                linksSelectedIndex = (linksSelectedIndex - 1 + linkedNotes.length) % linkedNotes.length;
                renderLinksList();
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                var linkedNotes = notes.filter(function(n) {
                    var title = n.title || 'Untitled';
                    return title.toLowerCase().includes(linksQuery.toLowerCase());
                }).slice(0, 10);
                if (linkedNotes[linksSelectedIndex]) {
                    insertLink(linkedNotes[linksSelectedIndex].id, linkedNotes[linksSelectedIndex].title || 'Untitled');
                }
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                hideLinksPopup();
                return;
            }
        }
        
        // Tab key - insert 2 spaces
        if (e.key === 'Tab') { 
            e.preventDefault(); 
            var s = rawEditor.selectionStart, en = rawEditor.selectionEnd; 
            rawEditor.setRangeText('  ', s, en, 'end'); 
        }
        
        // Shift+P - show blocks popup
        if (e.shiftKey && e.key === 'P') { 
            e.preventDefault();
            blocksQuery = '';
            blocksSelectedIndex = 0;
            showBlocksPopup({ left: 0, top: 0, cursorAt: rawEditor.selectionStart });
            return;
        }
        
        // Shift+L - show links popup
        if (e.shiftKey && e.key === 'L') { 
            e.preventDefault();
            linksQuery = '';
            linksSelectedIndex = 0;
            showLinksPopup({ left: 0, top: 0, cursorAt: rawEditor.selectionStart }, '');
            return;
        }
        
        // Ctrl+S - save
        if ((e.ctrlKey || e.metaKey) && e.key === 's') { 
            e.preventDefault(); 
            if (typeof saveCurrentNote === 'function') saveCurrentNote(); 
        }
    });
    
    // Handle Ctrl+P for blocks and Ctrl+L for links
    rawEditor.addEventListener('input', function (e) {
        // Links are now triggered by Ctrl+L only
    });
    
    // Blocks search input
    var blocksSearch = document.getElementById('blocks-search');
    if (blocksSearch) {
        blocksSearch.addEventListener('input', function (e) {
            blocksQuery = e.target.value;
            blocksSelectedIndex = 0;
            renderBlocksList();
        });
        
        // Handle keyboard navigation in blocks search
        blocksSearch.addEventListener('keydown', function (e) {
            var filtered = BLOCKS.filter(function(b) {
                return b.name.toLowerCase().includes(blocksQuery.toLowerCase()) ||
                       b.id.includes(blocksQuery.toLowerCase()) ||
                       (b.shortcut && b.shortcut.includes(blocksQuery.toLowerCase()));
            });
            
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                blocksSelectedIndex = (blocksSelectedIndex + 1) % filtered.length;
                renderBlocksList();
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                blocksSelectedIndex = (blocksSelectedIndex - 1 + filtered.length) % filtered.length;
                renderBlocksList();
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                if (filtered[blocksSelectedIndex]) {
                    insertBlock(filtered[blocksSelectedIndex].id);
                }
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                hideBlocksPopup();
                rawEditor.focus();
                return;
            }
        });
    }
    
    // Links search input
    var linksSearch = document.getElementById('links-search');
    if (linksSearch) {
        linksSearch.addEventListener('input', function (e) {
            linksQuery = e.target.value;
            linksSelectedIndex = 0;
            renderLinksList();
        });
        
        // Handle keyboard navigation in links search
        linksSearch.addEventListener('keydown', function (e) {
            var linkedNotes = notes.filter(function(n) {
                var title = n.title || 'Untitled';
                return title.toLowerCase().includes(linksQuery.toLowerCase());
            }).slice(0, 10);
            
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                linksSelectedIndex = (linksSelectedIndex + 1) % linkedNotes.length;
                renderLinksList();
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                linksSelectedIndex = (linksSelectedIndex - 1 + linkedNotes.length) % linkedNotes.length;
                renderLinksList();
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                if (linkedNotes[linksSelectedIndex]) {
                    insertLink(linkedNotes[linksSelectedIndex].id, linkedNotes[linksSelectedIndex].title || 'Untitled');
                }
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                hideLinksPopup();
                rawEditor.focus();
                return;
            }
        });
    }
    
    // Close popups when clicking outside
    document.addEventListener('click', function (e) {
        if (!e.target.closest('#blocks-popup') && blocksPopupActive) {
            hideBlocksPopup();
        }
        if (!e.target.closest('#links-popup') && linksPopupActive) {
            hideLinksPopup();
        }
    });
    
    // Close popups with Escape key
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            if (blocksPopupActive) hideBlocksPopup();
            if (linksPopupActive) hideLinksPopup();
        }
    });
}
