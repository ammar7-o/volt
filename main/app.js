// <!-- ============================================================
//      JAVASCRIPT
// ============================================================ -->

/* ============================================================
   STATE
============================================================ */
var DB_NOTES = 'nv_notes_v2';
var DB_FOLDERS = 'nv_folders_v2';
var DB_SETTINGS = 'nv_settings_v2';

var notes = [];
var folders = [];   // [{id, name, open:bool}]
var currentNoteId = null;
var activeFilter = 'all';
var activeTag = null;
var sidebarQuery = '';
var contextNoteId = null;
var pendingDeleteId = null;
var pendingFolderAction = null;
var searchMatches = [];
var searchCurrent = 0;
var autoSaveTimer = null;
var dragNoteId = null;
var dragFolderId = null;
var selectedItems = [];
var lastSelectedNoteId = null;
var lastSelectedFolderId = null;

var settings = {
    theme: 'dark', autosave: true, spellcheck: false,
    fontSize: 1.05, lineHeight: 1.75, fontFamily: 'Literata', editorFontSize: 1, primaryColor: '#7c6aff'
};

// helpers
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function escH(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function download(content, filename, mime) {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
}
function uid2() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

function adjustColorBrightness(hex, percent) {
    var num = parseInt(hex.replace('#', ''), 16);
    var amt = Math.round(2.55 * percent);
    var R = (num >> 16) + amt;
    var G = (num >> 8 & 0x00FF) + amt;
    var B = (num & 0x0000FF) + amt;
    return '#' + (0x1000000 + (R < 255 ? R < 1 ? 0 : R : 255) * 0x10000 + (G < 255 ? G < 1 ? 0 : G : 255) * 0x100 + (B < 255 ? B < 1 ? 0 : B : 255)).toString(16).slice(1);
}

function openBlocksPopup() {
    if (!currentNoteId) { toast('Select or create a note first'); return; }
    var rawEditor = document.getElementById('raw-editor');
    if (rawEditor && window.showBlocksPopup) {
        window.showBlocksPopup({ left: 0, top: 0, cursorAt: rawEditor.selectionStart });
    }
}

function createNote(type = 'md', folderId = null) {
    return {
        id: uid(), title: '', content: '', type, tags: [], pinned: false,
        folderId: folderId, createdAt: Date.now(), updatedAt: Date.now()
    };
}
function createFolder(name, parentId = null) {
    return { id: uid(), name: name, open: true, parentId: parentId };
}

/* ============================================================
   STORAGE
============================================================ */
async function saveNotes() { await localforage.setItem(DB_NOTES, notes); }
async function saveFolders() { await localforage.setItem(DB_FOLDERS, folders); }
async function saveSettings() { await localforage.setItem(DB_SETTINGS, settings); }
async function loadAll() {
    notes = (await localforage.getItem(DB_NOTES)) || [];
    folders = (await localforage.getItem(DB_FOLDERS)) || [];
    var s = await localforage.getItem(DB_SETTINGS);
    if (s) { var k; for (k in s) { if (s.hasOwnProperty(k)) settings[k] = s[k]; } }
}

/* ============================================================
   MARKED CONFIG
============================================================ */
marked.setOptions({
    breaks: true,
    gfm: true
});

// Custom renderer for checkboxes, highlights, images
var renderer = new marked.Renderer();
renderer.image = function (href, title, text) { return '<img src="' + href + '" alt="' + text + '" title="' + (title || '') + '" class="zoomable-note-img" style="cursor:zoom-in">'; };

marked.use({ renderer });

function processContent(raw) {
    // ==highlight==
    var withHL = raw.replace(/==(.+?)==/g, '<mark>$1</mark>');
    // [[internal links]]
    var withLinks = withHL.replace(/\[\[([^\]]+)\]\]/g, function(match, title) {
        var note = notes.find(function(n) { return (n.title || 'Untitled') === title; });
        if (note) {
            return '<a href="#" class="internal-link" data-note-id="' + note.id + '">' + title + '</a>';
        }
        return '<span class="broken-link">' + title + '</span>';
    });
    // task list fix
    var parsed = marked.parse(withLinks);
    return parsed;
}

/* ============================================================
   RENDER
============================================================ */
/* ============================================================
   FOLDER MANAGEMENT
============================================================ */
function openFolderModal(mode, folderId) {
    pendingFolderAction = { mode: mode, folderId: folderId || null, parentId: null };
    var inp = document.getElementById('folder-name-input');
    var parentSelect = document.getElementById('folder-parent-select');
    document.getElementById('folder-modal-title').textContent = mode === 'new' ? 'New Folder' : 'Rename Folder';
    document.getElementById('folder-confirm-btn').textContent = mode === 'new' ? 'Create' : 'Rename';
    inp.value = mode === 'rename' ? (folders.find(function (x) { return x.id === folderId; }) || { name: '' }).name : '';
    
    // Populate parent folder select
    parentSelect.innerHTML = '<option value="">None (root level)</option>';
    folders.forEach(function(f) {
        if (mode === 'rename' && f.id === folderId) return;
        var option = document.createElement('option');
        option.value = f.id;
        option.textContent = f.name;
        parentSelect.appendChild(option);
    });
    
    parentSelect.style.display = mode === 'new' ? 'block' : 'none';
    parentSelect.previousElementSibling.style.display = mode === 'new' ? 'block' : 'none';
    
    openModal('folder-modal');
    setTimeout(function () { inp.focus(); }, 60);
}
function confirmFolderAction() {
    var name = document.getElementById('folder-name-input').value.trim();
    if (!name) return;
    var mode = pendingFolderAction.mode, fid = pendingFolderAction.folderId;
    var parentSelect = document.getElementById('folder-parent-select');
    var parentId = mode === 'new' && parentSelect ? parentSelect.value : null;
    if (parentId === '') parentId = null;
    
    if (mode === 'new') { 
        var newFolder = createFolder(name, parentId);
        folders.push(newFolder); 
        toast('Folder created');
    }
    else { var f = folders.find(function (x) { return x.id === fid; }); if (f) { f.name = name; toast('Folder renamed'); } }
    saveFolders(); renderNoteList(); closeModal('folder-modal');
}
function getFolderDepth(folderId, depth) {
    depth = depth || 0;
    var folder = folders.find(function(f) { return f.id === folderId; });
    if (!folder || !folder.parentId) return depth;
    return getFolderDepth(folder.parentId, depth + 1);
}

function openMoveModal(noteId) {
    var note = notes.find(function (n) { return n.id === noteId; }); if (!note) return;
    var list = document.getElementById('folder-select-list');
    
    // Update modal title
    var moveModalTitle = document.querySelector('#move-modal .modal-header h3');
    if (moveModalTitle) moveModalTitle.textContent = 'Move to Folder';
    var html = '<div class="folder-select-item' + (note.folderId === null ? ' fsi-active' : '') + '" data-move="__unfiled__"><i class="fa-solid fa-inbox"></i> Unfiled</div>';
    
    // Sort folders by parentId for proper nesting display
    var rootFolders = folders.filter(function(f) { return !f.parentId; });
    rootFolders.forEach(function(f) {
        html += renderFolderSelectItem(f, note.folderId);
    });
    
    list.innerHTML = html;
    list.querySelectorAll('[data-move]').forEach(function (el) {
        el.addEventListener('click', function () {
            note.folderId = el.dataset.move === '__unfiled__' ? null : el.dataset.move;
            note.updatedAt = Date.now(); saveNotes(); renderNoteList(); closeModal('move-modal');
            var fname = note.folderId ? (folders.find(function (f) { return f.id === note.folderId; }) || { name: '?' }).name : 'Unfiled';
            toast('Moved to ' + fname);
        });
    });
    openModal('move-modal');
}

function openMultiMoveModal(noteIds) {
    var list = document.getElementById('folder-select-list');
    
    // Update modal title
    var moveModalTitle = document.querySelector('#move-modal .modal-header h3');
    if (moveModalTitle) moveModalTitle.textContent = 'Move ' + noteIds.length + ' Notes';
    
    var html = '<div class="folder-select-item" data-multimove="__unfiled__"><i class="fa-solid fa-inbox"></i> Unfiled</div>';
    
    var rootFolders = folders.filter(function(f) { return !f.parentId; });
    rootFolders.forEach(function(f) {
        html += renderFolderSelectItemForMultiMove(f, null);
    });
    
    list.innerHTML = html;
    list.querySelectorAll('[data-multimove]').forEach(function (el) {
        el.addEventListener('click', function () {
            var targetFolderId = el.dataset.multimove === '__unfiled__' ? null : el.dataset.multimove;
            noteIds.forEach(function(noteId) {
                var note = notes.find(function (n) { return n.id === noteId; });
                if (note) {
                    note.folderId = targetFolderId;
                    note.updatedAt = Date.now();
                }
            });
            saveNotes(); renderNoteList(); closeModal('move-modal');
            var fname = targetFolderId ? (folders.find(function (f) { return f.id === targetFolderId; }) || { name: '?' }).name : 'Unfiled';
            toast('Moved ' + noteIds.length + ' notes to ' + fname);
            selectedItems = [];
        });
    });
    openModal('move-modal');
}

function renderFolderSelectItemForMultiMove(folder, currentFolderId) {
    var depth = getFolderDepth(folder.id);
    var indent = depth * 16;
    var html = '<div class="folder-select-item" data-multimove="' + folder.id + '" style="padding-left:' + indent + 'px"><i class="fa-solid fa-folder" style="color:var(--gold)"></i> ' + escH(folder.name) + '</div>';
    
    var childFolders = folders.filter(function(f) { return f.parentId === folder.id; });
    childFolders.forEach(function(child) {
        html += renderFolderSelectItemForMultiMove(child, currentFolderId);
    });
    
    return html;
}

function renderFolderSelectItem(folder, currentFolderId) {
    var depth = getFolderDepth(folder.id);
    var indent = depth * 16;
    var html = '<div class="folder-select-item' + (currentFolderId === folder.id ? ' fsi-active' : '') + '" data-move="' + folder.id + '" style="padding-left:' + indent + 'px"><i class="fa-solid fa-folder" style="color:var(--gold)"></i> ' + escH(folder.name) + '</div>';
    
    var childFolders = folders.filter(function(f) { return f.parentId === folder.id; });
    childFolders.forEach(function(child) {
        html += renderFolderSelectItem(child, currentFolderId);
    });
    
    return html;
}
function dropToFolder(e, folderId) {
    e.preventDefault(); e.currentTarget.classList.remove('drag-over', 'dz-hover');
    if (!dragNoteId) return;
    var note = notes.find(function (n) { return n.id === dragNoteId; }); if (!note) return;
    note.folderId = folderId || null; note.updatedAt = Date.now();
    saveNotes(); renderNoteList();
    var fname = folderId ? (folders.find(function (f) { return f.id === folderId; }) || { name: '?' }).name : 'Unfiled';
    toast('Moved to ' + fname);
}

function dropFolderToFolder(e, targetFolderId) {
    e.preventDefault(); 
    e.currentTarget.classList.remove('drag-over', 'dz-hover');
    if (!dragFolderId || dragFolderId === targetFolderId) return;
    
    // Prevent dropping into own children (circular reference)
    var isChild = function(parentId, childId) {
        if (!parentId) return false;
        if (parentId === childId) return true;
        var child = folders.find(function(f) { return f.id === childId; });
        return child && isChild(parentId, child.parentId);
    };
    
    if (isChild(targetFolderId, dragFolderId)) {
        toast('Cannot move folder into itself', 'error');
        return;
    }
    
    var folder = folders.find(function (f) { return f.id === dragFolderId; }); 
    if (!folder) return;
    
    folder.parentId = targetFolderId;
    saveFolders(); renderNoteList();
    var fname = folders.find(function (f) { return f.id === targetFolderId; }) || { name: '?' };
    toast('Moved to ' + fname.name);
}
function exportAll() {
    var backup = { version: 2, exportedAt: Date.now(), notes: notes, folders: folders };
    download(JSON.stringify(backup, null, 2), 'notvault-backup-' + Date.now() + '.json', 'application/json');
    toast('Backup: ' + notes.length + ' notes, ' + folders.length + ' folders');
}

function getFolderPath(folderId) {
    var path = [];
    var currentId = folderId;
    while (currentId) {
        var folder = folders.find(function(f) { return f.id === currentId; });
        if (folder) {
            path.unshift(folder.name);
            currentId = folder.parentId;
        } else {
            break;
        }
    }
    return path;
}

function exportAsFolder() {
    var zip = new JSZip();
    
    // Add notes to folders
    notes.forEach(function(n) {
        var filePath;
        if (n.folderId) {
            var folderPath = getFolderPath(n.folderId);
            if (folderPath.length > 0) {
                filePath = folderPath.join('/') + '/' + (n.title || 'untitled') + '.md';
            } else {
                filePath = (n.title || 'untitled') + '.md';
            }
        } else {
            filePath = (n.title || 'untitled') + '.md';
        }
        zip.file(filePath, n.content);
    });
    
    zip.generateAsync({ type: 'blob' }).then(function(content) {
        var blob = new Blob([content], { type: 'application/zip' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'notes-export-' + Date.now() + '.zip';
        a.click();
        URL.revokeObjectURL(url);
        toast('Exported: ' + notes.length + ' notes in folder structure');
    });
}

function importFromFolder(file) {
    JSZip.loadAsync(file).then(function(zip) {
        var newNotes = [];
        var folderMap = {};
        
        // First pass: create folders
        zip.forEach(function(relativePath, zipEntry) {
            if (zipEntry.dir && relativePath !== '') {
                var folderName = relativePath.replace(/\/$/, '');
                var parts = folderName.split('/');
                var parentId = null;
                
                // Create folder hierarchy
                var currentPath = '';
                parts.forEach(function(part, idx) {
                    currentPath = currentPath ? currentPath + '/' + part : part;
                    if (!folderMap[currentPath]) {
                        var newFolder = createFolder(part, parentId);
                        folders.push(newFolder);
                        folderMap[currentPath] = newFolder.id;
                    }
                    parentId = folderMap[currentPath];
                });
            }
        });
        
        // Second pass: create notes
        var mdFiles = [];
        zip.forEach(function(relativePath, zipEntry) {
            if (!zipEntry.dir && (relativePath.endsWith('.md') || relativePath.endsWith('.txt'))) {
                mdFiles.push(relativePath);
            }
        });
        
        var loadedCount = 0;
        mdFiles.forEach(function(relativePath) {
            zip.file(relativePath).async('string').then(function(content) {
                var fileName = relativePath.split('/').pop().replace(/\.[^.]+$/, '');
                var folderPath = relativePath.split('/');
                folderPath.pop();
                var folderId = null;
                
                if (folderPath.length > 0) {
                    var fullPath = folderPath.join('/');
                    folderId = folderMap[fullPath] || null;
                }
                
                var note = createNote('md', folderId);
                note.title = fileName;
                note.content = content;
                newNotes.push(note);
                loadedCount++;
                
                if (loadedCount === mdFiles.length) {
                    finishImport(newNotes);
                }
            });
        });
        
        if (mdFiles.length === 0) {
            toast('No markdown files found in ZIP', 'error');
        }
        
        function finishImport(importedNotes) {
            if (importedNotes.length === 0) {
                toast('No notes imported', 'error');
                return;
            }
            
            var merge = confirm('Merge with existing? OK=Merge  Cancel=Replace');
            if (merge) {
                importedNotes.forEach(function(n) { notes.push(n); });
                toast('Merged ' + importedNotes.length + ' notes');
            } else {
                notes = importedNotes;
                currentNoteId = null;
                document.getElementById('editor-area').classList.remove('visible');
                document.getElementById('no-note').classList.remove('hidden');
                toast('Replaced with ' + importedNotes.length + ' notes');
            }
            saveNotes(); saveFolders(); renderNoteList(); renderTagsRow();
        }
    }).catch(function(err) {
        toast('Invalid ZIP file', 'error');
    });
}
function importAll(file) {
    var reader = new FileReader();
    reader.onload = function (e) {
        try {
            var data = JSON.parse(e.target.result);
            if (!data.notes) throw new Error('bad');
            var merge = confirm('Merge with existing? OK=Merge  Cancel=Replace');
            if (merge) {
                var ids = new Set(notes.map(function (n) { return n.id; }));
                data.notes.forEach(function (n) { if (!ids.has(n.id)) notes.push(n); });
                var fids = new Set(folders.map(function (f) { return f.id; }));
                (data.folders || []).forEach(function (f) { if (!fids.has(f.id)) folders.push(f); });
                toast('Merged ' + data.notes.length + ' notes');
            } else {
                notes = data.notes; folders = data.folders || [];
                currentNoteId = null;
                document.getElementById('editor-area').classList.remove('visible');
                document.getElementById('no-note').classList.remove('hidden');
                toast('Replaced with backup');
            }
            saveNotes(); saveFolders(); renderNoteList(); renderTagsRow();
        } catch (err) { toast('Invalid backup file', 'error'); }
    };
    reader.readAsText(file);
}

/* ============================================================
   RENDER NOTE TREE (with folders)
============================================================ */
function noteItemHTML(n) {
    var date = new Date(n.updatedAt).toLocaleDateString('en', { month: 'short', day: 'numeric' });
    var tagsH = n.tags.slice(0, 2).map(function (t) { return '<span class="note-item-tag">' + escH(t) + '</span>'; }).join('');
    var pinH = n.pinned ? '<i class="fa-solid fa-thumbtack note-item-pinned"></i>' : '';
    var isSelected = selectedItems.indexOf(n.id) !== -1;
    return '<div class="note-item' + (n.id === currentNoteId ? ' active' : '') + (isSelected ? ' selected' : '') + '" data-id="' + n.id + '" draggable="true">'
        + '<div class="note-item-title">' + pinH + escH(n.title || 'Untitled') + '</div>'
        + '<div class="note-item-meta"><span class="note-item-date">' + date + '</span>'
        + '<div style="display:flex;align-items:center;gap:4px"><div class="note-item-tags">' + tagsH + '</div>'
        + '<div class="note-item-actions">'
        + '<button class="note-action-btn pin-btn" data-pin="' + n.id + '"><i class="fa-solid fa-thumbtack"></i></button>'
        + '<button class="note-action-btn" data-del="' + n.id + '"><i class="fa-solid fa-trash"></i></button>'
        + '</div></div></div></div>';
}
function getFiltered() {
    var list = notes.slice();
    if (activeFilter === 'pinned') list = list.filter(function (n) { return n.pinned; });
    if (activeTag) list = list.filter(function (n) { return n.tags.indexOf(activeTag) !== -1; });
    
    // Filter by folder (including nested folders)
    if (activeFolderId) {
        var folderIds = [activeFolderId];
        // Include all subfolder IDs
        var addSubfolders = function(parentId) {
            folders.forEach(function(f) {
                if (f.parentId === parentId) {
                    folderIds.push(f.id);
                    addSubfolders(f.id);
                }
            });
        };
        addSubfolders(activeFolderId);
        list = list.filter(function (n) { return n.folderId && folderIds.indexOf(n.folderId) !== -1; });
    }
    
    if (sidebarQuery) { var q = sidebarQuery.toLowerCase(); list = list.filter(function (n) { return n.title.toLowerCase().indexOf(q) !== -1 || n.content.toLowerCase().indexOf(q) !== -1; }); }
    list.sort(function (a, b) { if (a.pinned && !b.pinned) return -1; if (!a.pinned && b.pinned) return 1; return b.updatedAt - a.updatedAt; });
    return list;
}
function renderNoteList() {
    var tree = document.getElementById('note-list');
    var filtered = getFiltered();
    if (!filtered.length && !folders.length && !activeFolderId) { tree.innerHTML = '<div class="empty-state"><i class="fa-regular fa-note-sticky"></i><p>No notes</p></div>'; return; }
    var html = '';
    
    // If folder filter is active, show only that folder
    if (activeFolderId) {
        var activeFolder = folders.find(function(f) { return f.id === activeFolderId; });
        if (activeFolder) {
            // Add back button
            html += '<div style="padding:8px;margin-bottom:4px">'
                + '<button class="btn-ghost" onclick="clearFolderFilter()" style="font-size:0.8rem;padding:4px 10px">'
                + '<i class="fa-solid fa-arrow-left"></i> Back to All Notes</button></div>';
            
            // Render the active folder and its children
            html += renderFolderItem(activeFolder, filtered);
            
            // Also show subfolders
            var subfolders = folders.filter(function(f) { return f.parentId === activeFolderId; });
            subfolders.forEach(function(subfolder) {
                html += renderFolderItem(subfolder, filtered);
            });
        }
    } else {
        // Normal view - show all root level folders
        var rootFolders = folders.filter(function(f) { return !f.parentId; });
        rootFolders.forEach(function(folder) {
            html += renderFolderItem(folder, filtered);
        });
    }
    
    // Unfiled notes (notes without folder) - only show if no folder filter
    if (!activeFolderId) {
        var unfiled = filtered.filter(function (n) { return !n.folderId; });
        if (unfiled.length) {
            if (folders.length) html += '<div style="padding:5px 8px;font-size:.7rem;font-weight:600;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-top:4px"><i class="fa-solid fa-inbox" style="font-size:.7rem"></i> Unfiled</div>';
            html += unfiled.map(noteItemHTML).join('');
        }
    }
    
    // Add "new folder" button for nested folders
    html += '<div id="drop-unfiled" style="min-height:28px;border-radius:8px;border:2px dashed transparent;transition:all .2s;margin:4px 0"'
        + ' ondragover="event.preventDefault();this.classList.add(\x22dz-hover\x22);event.stopPropagation()"'
        + ' ondragleave="this.classList.remove(\x22dz-hover\x22);event.stopPropagation()"'
        + ' ondrop="handleUnfiledDrop(event)"></div>';
    tree.innerHTML = html;
    bindTree();
}

function handleUnfiledDrop(e) {
    e.preventDefault();
    e.currentTarget.classList.remove('dz-hover');
    
    if (dragNoteId) {
        dropToFolder(e, null);
    } else if (dragFolderId) {
        var folder = folders.find(function (f) { return f.id === dragFolderId; });
        if (folder) {
            folder.parentId = null;
            saveFolders();
            renderNoteList();
            toast('Moved to root level');
        }
    }
}

function renderFolderItem(folder, filtered) {
    var childFolders = folders.filter(function(f) { return f.parentId === folder.id; });
    var fn = filtered.filter(function (n) { return n.folderId === folder.id; });
    var fo = folder.open ? ' open' : '';
    var fid = folder.id;
    var fDragOver = 'ondragover="event.preventDefault();this.classList.add(\x22drag-over\x22);event.stopPropagation()"';
    var fDragLeave = 'ondragleave="this.classList.remove(\x22drag-over\x22);event.stopPropagation()"';
    var fDropNote = 'ondrop="dropToFolder(event,\x22' + fid + '\x22);event.stopPropagation()"';
    var fDropFolder = 'ondrop="dropFolderToFolder(event,\x22' + fid + '\x22);event.stopPropagation()"';
    
    var html = '<div class="folder-item' + fo + '" data-folder-id="' + fid + '">'
        + '<div class="folder-header" data-ftoggle="' + fid + '" ' + fDragOver + ' ' + fDragLeave + ' ' + fDropNote + ' ' + fDropFolder + '>'
        + '<i class="fa-solid fa-chevron-right folder-chevron"></i>'
        + '<i class="fa-solid fa-folder folder-icon"></i>'
        + '<span class="folder-name">' + escH(folder.name) + '</span>'
        + '<span class="folder-count">' + fn.length + '</span>'
        + '<div class="folder-actions">'
        + '<button class="folder-act-btn rename-btn" data-rename="' + fid + '"><i class="fa-solid fa-pen"></i></button>'
        + '<button class="folder-act-btn" data-newsubfolder="' + fid + '" title="New subfolder"><i class="fa-solid fa-folder-plus"></i></button>'
        + '<button class="folder-act-btn delbtn" data-delfolder="' + fid + '"><i class="fa-solid fa-trash"></i></button>'
        + '</div></div>'
        + '<div class="folder-children">';
    
    // Render child folders
    childFolders.forEach(function(childFolder) {
        html += renderFolderItem(childFolder, filtered);
    });
    
    // Render notes in this folder
    html += fn.map(noteItemHTML).join('');
    html += '</div></div>';
    
    return html;
}
function bindTree() {
    var tree = document.getElementById('note-list');
    
    // Note items
    tree.querySelectorAll('.note-item').forEach(function (el) {
        el.addEventListener('click', function (e) {
            if (e.target.closest('.note-item-actions')) return;
            
            if (e.ctrlKey || e.metaKey) {
                // Ctrl/Cmd + click: toggle selection
                var noteId = el.dataset.id;
                var idx = selectedItems.indexOf(noteId);
                if (idx === -1) {
                    selectedItems.push(noteId);
                    el.classList.add('selected');
                } else {
                    selectedItems.splice(idx, 1);
                    el.classList.remove('selected');
                }
                lastSelectedNoteId = noteId;
            } else if (e.shiftKey && lastSelectedNoteId) {
                // Shift + click: range selection
                var noteElements = Array.from(tree.querySelectorAll('.note-item'));
                var startIdx = noteElements.findIndex(function(nel) { return nel.dataset.id === lastSelectedNoteId; });
                var endIdx = noteElements.findIndex(function(nel) { return nel.dataset.id === el.dataset.id; });
                if (startIdx !== -1 && endIdx !== -1) {
                    var minIdx = Math.min(startIdx, endIdx);
                    var maxIdx = Math.max(startIdx, endIdx);
                    for (var i = minIdx; i <= maxIdx; i++) {
                        var nid = noteElements[i].dataset.id;
                        if (selectedItems.indexOf(nid) === -1) {
                            selectedItems.push(nid);
                            noteElements[i].classList.add('selected');
                        }
                    }
                }
            } else {
                // Normal click: open note and clear selection
                if (selectedItems.length > 0) {
                    selectedItems = [];
                    tree.querySelectorAll('.note-item.selected').forEach(function(sel) {
                        sel.classList.remove('selected');
                    });
                }
                openNote(el.dataset.id);
            }
        });
        el.addEventListener('contextmenu', function (e) { 
            if (selectedItems.indexOf(el.dataset.id) === -1) {
                if (selectedItems.length > 0) {
                    selectedItems = [];
                    tree.querySelectorAll('.note-item.selected').forEach(function(sel) {
                        sel.classList.remove('selected');
                    });
                }
                el.classList.add('selected');
                selectedItems.push(el.dataset.id);
            }
            showContextMenu(e, el.dataset.id); 
        });
        el.addEventListener('dragstart', function (e) { dragNoteId = el.dataset.id; e.dataTransfer.effectAllowed = 'move'; setTimeout(function () { el.classList.add('dragging'); }, 0); });
        el.addEventListener('dragend', function () { el.classList.remove('dragging'); dragNoteId = null; });
    });
    
    // Folder items - click handlers
    tree.querySelectorAll('.folder-item').forEach(function (el) {
        var folderId = el.dataset.folderId;
        var hdr = el.querySelector('.folder-header');
        
        // Click to toggle/expand
        hdr.addEventListener('click', function (e) {
            if (e.target.closest('.folder-actions')) return;
            
            if (e.ctrlKey || e.metaKey) {
                // Ctrl/Cmd + click: toggle folder selection
                var idx = selectedItems.indexOf('folder:' + folderId);
                if (idx === -1) {
                    selectedItems.push('folder:' + folderId);
                    el.classList.add('selected');
                } else {
                    selectedItems.splice(idx, 1);
                    el.classList.remove('selected');
                }
                lastSelectedFolderId = folderId;
            } else if (e.shiftKey && lastSelectedFolderId) {
                // Shift + click: range selection (for folders)
            } else {
                // Normal click: toggle expand and clear selection
                if (selectedItems.length > 0) {
                    selectedItems = [];
                    tree.querySelectorAll('.selected').forEach(function(sel) {
                        sel.classList.remove('selected');
                    });
                }
                var f = folders.find(function (x) { return x.id === folderId; });
                if (f) { f.open = !f.open; saveFolders(); renderNoteList(); }
            }
        });
        
        // Right-click context menu for folders
        hdr.addEventListener('contextmenu', function (e) {
            e.preventDefault();
            if (selectedItems.indexOf('folder:' + folderId) === -1) {
                if (selectedItems.length > 0) {
                    selectedItems = [];
                    tree.querySelectorAll('.selected').forEach(function(sel) {
                        sel.classList.remove('selected');
                    });
                }
                el.classList.add('selected');
                selectedItems.push('folder:' + folderId);
            }
            showFolderContextMenu(e, folderId);
        });
        
        // Drag handlers for folder header
        var hdr = el.querySelector('.folder-header');
        hdr.addEventListener('dragstart', function (e) {
            dragFolderId = folderId;
            e.dataTransfer.effectAllowed = 'move';
            e.stopPropagation();
            setTimeout(function () { el.classList.add('dragging'); }, 0);
        });
        hdr.addEventListener('dragend', function (e) {
            el.classList.remove('dragging');
            dragFolderId = null;
            e.stopPropagation();
        });
    });
    
    tree.querySelectorAll('[data-pin]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); togglePin(b.dataset.pin); }); });
    tree.querySelectorAll('[data-del]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); confirmDelete(b.dataset.del); }); });
    tree.querySelectorAll('[data-rename]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); openFolderModal('rename', b.dataset.rename); }); });
    tree.querySelectorAll('[data-newsubfolder]').forEach(function (b) { 
        b.addEventListener('click', function (e) { 
            e.stopPropagation(); 
            pendingFolderAction = { mode: 'new', folderId: null, parentId: b.dataset.newsubfolder };
            document.getElementById('folder-modal-title').textContent = 'New Subfolder';
            document.getElementById('folder-confirm-btn').textContent = 'Create';
            document.getElementById('folder-name-input').value = '';
            document.getElementById('folder-parent-select').style.display = 'none';
            document.getElementById('folder-parent-select').previousElementSibling.style.display = 'none';
            openModal('folder-modal');
            setTimeout(function () { document.getElementById('folder-name-input').focus(); }, 60);
        }); 
    });
    tree.querySelectorAll('[data-delfolder]').forEach(function (b) {
        b.addEventListener('click', function (e) {
            e.stopPropagation();
            var fid = b.dataset.delfolder;
            if (!confirm('Delete folder? Notes become Unfiled.')) return;
            notes.forEach(function (n) { if (n.folderId === fid) n.folderId = null; });
            // Also move child folders to root
            folders.forEach(function(f) { if (f.parentId === fid) f.parentId = null; });
            folders = folders.filter(function (f) { return f.id !== fid; });
            saveNotes(); saveFolders(); renderNoteList(); toast('Folder deleted');
        });
    });
    
    // Folder drag and drop
    tree.querySelectorAll('[data-folder-drag]').forEach(function (el) {
        el.addEventListener('dragstart', function (e) {
            dragFolderId = el.dataset.folderDrag;
            e.dataTransfer.effectAllowed = 'move';
            setTimeout(function () { el.closest('.folder-item').classList.add('dragging'); }, 0);
        });
        el.addEventListener('dragend', function (e) {
            el.closest('.folder-item').classList.remove('dragging');
            dragFolderId = null;
        });
    });
}

function renderTagsRow() {
    var allTags = [];
    notes.forEach(function (n) { n.tags.forEach(function (t) { if (allTags.indexOf(t) === -1) allTags.push(t); }); });
    allTags.sort();
    var el = document.getElementById('tags-row');
    if (!allTags.length) { el.innerHTML = ''; return; }
    el.innerHTML = allTags.map(function (t) {
        return '<span class="tag-chip ' + (activeTag === t ? 'active' : '') + '" onclick="filterByTag(' + JSON.stringify(t) + ')">' + escH(t) + '</span>';
    }).join('');
}
function filterByTag(tag) {
    activeTag = (activeTag === tag) ? null : tag;
    renderTagsRow();
    renderNoteList();
}

var activeFolderId = null;

function filterByFolder(folderId) {
    activeFolderId = folderId;
    activeTag = null;
    renderTagsRow();
    renderNoteList();
}

function clearFolderFilter() {
    activeFolderId = null;
    renderNoteList();
}

function renderPreview() {
    var note = notes.find(function (n) { return n.id === currentNoteId; });
    if (!note) return;
    var html = processContent(note.content);
    document.getElementById('preview-pane').innerHTML = html;
    // Syntax highlight
    document.querySelectorAll('#preview-pane pre code').forEach(function (el) { hljs.highlightElement(el); });
    
    // Add copy button to code blocks
    document.querySelectorAll('#preview-pane pre').forEach(function(pre) {
        var wrapper = document.createElement('div');
        wrapper.className = 'code-block-wrapper';
        pre.parentNode.insertBefore(wrapper, pre);
        wrapper.appendChild(pre);
        
        var copyBtn = document.createElement('button');
        copyBtn.className = 'copy-code-btn';
        copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i>';
        copyBtn.title = 'Copy code';
        copyBtn.addEventListener('click', function() {
            var code = pre.querySelector('code');
            var text = code ? code.textContent : pre.textContent;
            navigator.clipboard.writeText(text).then(function() {
                copyBtn.innerHTML = '<i class="fa-solid fa-check"></i>';
                copyBtn.classList.add('copied');
                setTimeout(function() {
                    copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i>';
                    copyBtn.classList.remove('copied');
                }, 2000);
            });
        });
        wrapper.appendChild(copyBtn);
    });
    
    // Bind image zoom
    document.querySelectorAll('#preview-pane .zoomable-note-img, #preview-pane img').forEach(function (img) {
        img.addEventListener('click', function () { openImgZoom(img.src); });
    });
    // Bind internal links
    document.querySelectorAll('#preview-pane .internal-link').forEach(function (link) {
        link.addEventListener('click', function (e) {
            e.preventDefault();
            var noteId = link.dataset.noteId;
            openNote(noteId);
        });
    });
    updateTOC();
}

function updateWordCount() {
    var note = notes.find(function (n) { return n.id === currentNoteId; });
    if (!note) return;
    var words = note.content.trim() ? note.content.trim().split(/\s+/).length : 0;
    document.getElementById('word-count').textContent = words + ' word' + (words !== 1 ? 's' : '');
}

function updateTOC() {
    var tocList = document.getElementById('toc-list');
    tocList.innerHTML = '';
    var headings = document.querySelectorAll('#preview-pane h1,#preview-pane h2,#preview-pane h3,#preview-pane h4');
    headings.forEach(function (h, i) {
        if (!h.id) h.id = 'nh-' + i;
        var li = document.createElement('li');
        li.textContent = h.textContent;
        li.style.paddingLeft = ((parseInt(h.tagName[1]) - 1) * 12) + 'px';
        li.addEventListener('click', function () {
            h.scrollIntoView({ behavior: 'smooth', block: 'start' });
            // active highlight
            tocList.querySelectorAll('li').forEach(function (l) { l.classList.remove('active'); });
            li.classList.add('active');
        });
        tocList.appendChild(li);
    });
}

/* ============================================================
   OPEN / CREATE NOTE
============================================================ */
function openNote(id) {
    var note = notes.find(function (n) { return n.id === id; });
    if (!note) return;
    currentNoteId = id;

    document.getElementById('no-note').classList.add('hidden');
    document.getElementById('editor-area').classList.add('visible');
    document.getElementById('note-title-input').value = note.title;
    document.getElementById('raw-editor').value = note.content;
    document.getElementById('tag-input').value = note.tags.join(', ');
    document.getElementById('pin-note-btn').classList.toggle('active', note.pinned);

    // Breadcrumb
    var bc = document.getElementById('note-breadcrumb');
    if (bc) {
        bc.style.display = 'flex';
        var bcHtml = '<i class="fa-solid fa-house" style="font-size:.68rem;cursor:pointer" onclick="clearFolderFilter()"></i>';
        
        // Build folder path for nested folders
        if (note.folderId) {
            var folderPath = [];
            var currentFolderId = note.folderId;
            while (currentFolderId) {
                var f = folders.find(function (x) { return x.id === currentFolderId; });
                if (f) {
                    folderPath.unshift(f);
                    currentFolderId = f.parentId;
                } else {
                    break;
                }
            }
            
            // Render folder path
            folderPath.forEach(function(f, idx) {
                bcHtml += ' <i class="fa-solid fa-chevron-right" style="font-size:.6rem;color:var(--text3)"></i> '
                    + '<span class="folder-breadcrumb-item" style="color:var(--gold);cursor:pointer" onclick="filterByFolder(\'' + f.id + '\')"><i class="fa-solid fa-folder"></i> ' + escH(f.name) + '</span>';
            });
        }
        
        bcHtml += ' <i class="fa-solid fa-chevron-right" style="font-size:.6rem;color:var(--text3)"></i> '
            + '<span style="color:var(--text2)">' + escH(note.title || 'Untitled') + '</span>';
        bc.innerHTML = bcHtml;
    }

    // Update URL hash
    history.replaceState(null, '', '#note=' + id);

    renderPreview();
    updateWordCount();
    renderNoteList();
    if (window.innerWidth <= 768) closeMobileSidebar();
}

function newNote(type, folderId) {
    type = type || 'md';
    folderId = folderId || null;
    var note = createNote(type, folderId);
    notes.unshift(note);
    saveNotes();
    renderNoteList();
    renderTagsRow();
    openNote(note.id);
    setTimeout(function () { document.getElementById('note-title-input').focus(); }, 50);
}

/* ============================================================
   SAVE NOTE
============================================================ */
function saveCurrentNote() {
    var note = notes.find(function (n) { return n.id === currentNoteId; });
    if (!note) return;
    note.title = document.getElementById('note-title-input').value;
    note.content = document.getElementById('raw-editor').value;
    var rawTags = document.getElementById('tag-input').value;
    note.tags = rawTags.split(',').map(function (t) { return t.trim(); }).filter(Boolean);
    note.updatedAt = Date.now();
    saveNotes();
    renderNoteList();
    renderTagsRow();
    renderPreview();
    updateWordCount();
    // Update breadcrumb title
    var bc = document.getElementById('note-breadcrumb');
    if (bc && bc.style.display !== 'none') {
        var spans = bc.querySelectorAll('span');
        if (spans.length) spans[spans.length - 1].textContent = note.title || 'Untitled';
    }
    var ind = document.getElementById('save-indicator');
    ind.classList.add('visible');
    setTimeout(function () { ind.classList.remove('visible'); }, 1400);
}

function triggerAutoSave() {
    if (!settings.autosave) return;
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(saveCurrentNote, 300);
}

/* ============================================================
   DELETE / PIN
============================================================ */
var pendingDeleteId = null;

function confirmDelete(id) {
    pendingDeleteId = id;
    openModal('delete-modal');
}

function deleteNote(id) {
    notes = notes.filter(function (n) { return n.id !== id; });
    saveNotes();
    if (currentNoteId === id) {
        currentNoteId = null;
        document.getElementById('editor-area').classList.remove('visible');
        document.getElementById('no-note').classList.remove('hidden');
        history.replaceState(null, '', location.pathname);
    }
    renderNoteList();
    renderTagsRow();
    toast('Note deleted', 'error');
}

function togglePin(id) {
    var note = notes.find(function (n) { return n.id === id; });
    if (!note) return;
    note.pinned = !note.pinned;
    note.updatedAt = Date.now();
    saveNotes();
    renderNoteList();
    if (currentNoteId === id) {
        document.getElementById('pin-note-btn').classList.toggle('active', note.pinned);
    }
    toast(note.pinned ? 'Note pinned 📌' : 'Note unpinned');
}

function duplicateNote(id) {
    var src = notes.find(function (n) { return n.id === id; });
    if (!src) return;
    var dup = Object.assign({}, src, { id: uid(), title: src.title + ' (copy)', createdAt: Date.now(), updatedAt: Date.now() });
    notes.unshift(dup);
    saveNotes();
    renderNoteList();
    openNote(dup.id);
    toast('Note duplicated');
}

/* ============================================================
    RTL SUPPORT
============================================================ */
var isRTL = false;

function toggleRTL() {
    isRTL = !isRTL;
    var editorWrap = document.getElementById('editor-wrap');
    var rtlBtn = document.querySelector('[onclick="toggleRTL()"]');
    
    if (isRTL) {
        editorWrap.classList.add('rtl-editor');
        if (rtlBtn) rtlBtn.classList.add('active');
        toast('RTL mode enabled', 'info');
    } else {
        editorWrap.classList.remove('rtl-editor');
        if (rtlBtn) rtlBtn.classList.remove('active');
        toast('RTL mode disabled', 'info');
    }
    renderPreview();
}

/* ============================================================
    FILTERS
============================================================ */
// filterByTag defined above with renderTagsRow

/* ============================================================
   FORMAT HELPERS
============================================================ */
var TICK = '\x60';
var FMT = {
    bold: ['**', '**', 'bold text'],
    italic: ['*', '*', 'italic text'],
    strike: ['~~', '~~', 'text'],
    code: [TICK, TICK, 'code'],
    codeblock: ['\n' + TICK + TICK + TICK + '\n', '\n' + TICK + TICK + TICK + '\n', 'code'],
    link: ['[', '](url)', 'link text'],
    h1: ['# ', '', 'Heading 1'],
    h2: ['## ', '', 'Heading 2'],
    h3: ['### ', '', 'Heading 3'],
    quote: ['> ', '', 'quote'],
    list: ['- ', '', 'item'],
    olist: ['1. ', '', 'item'],
    table: ['| Col1 | Col2 |\n| --- | --- |\n| cell | cell |', '', ''],
    check: ['- [ ] ', '', 'task'],
    highlight: ['==', '==', 'highlight'],
    hr: ['\n---\n', '', '']
};

function applyFormat(type) {
    var ta = document.getElementById('raw-editor');
    var _fmt = FMT[type]; var pre = _fmt[0], post = _fmt[1], placeholder = _fmt[2];
    var start = ta.selectionStart, end = ta.selectionEnd;
    var selected = ta.value.slice(start, end) || placeholder;
    var replacement = pre + selected + post;
    ta.setRangeText(replacement, start, end, 'end');
    ta.focus();
    triggerAutoSave();
}

/* ============================================================
   INITIALIZATION
============================================================ */

/* ============================================================
   MODE TOGGLE (Edit / Split / Preview)
============================================================ */
function setEditorMode(mode) {
    var wrap = document.getElementById('editor-wrap');
    wrap.classList.remove('split', 'preview-mode');
    document.querySelectorAll('.mode-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.mode === mode); });
    if (mode === 'split') wrap.classList.add('split');
    if (mode === 'preview') wrap.classList.add('preview-mode');
    if (mode === 'edit') { /* default */ }
    if (mode !== 'edit') renderPreview();
}

/* ============================================================
   RESIZE HANDLER FOR SPLIT MODE
 ============================================================ */
(function() {
    var handle = document.getElementById('editor-resize-handle');
    var editor = document.getElementById('raw-editor');
    var isDragging = false;
    var startX = 0;
    var startWidth = 0;
    
    if (!handle || !editor) return;
    
    handle.addEventListener('mousedown', function(e) {
        isDragging = true;
        handle.classList.add('dragging');
        startX = e.clientX;
        startWidth = editor.offsetWidth;
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
        e.preventDefault();
    });
    
    document.addEventListener('mousemove', function(e) {
        if (!isDragging) return;
        var diff = e.clientX - startX;
        var newWidth = startWidth + diff;
        var containerWidth = document.getElementById('editor-wrap').offsetWidth;
        newWidth = Math.max(150, Math.min(containerWidth - 150, newWidth));
        editor.style.flex = 'none';
        editor.style.width = newWidth + 'px';
    });
    
    document.addEventListener('mouseup', function() {
        if (isDragging) {
            isDragging = false;
            handle.classList.remove('dragging');
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
        }
    });
})();

/* ============================================================
   EXPORT
 ============================================================ */
function exportNote(format) {
    var note = notes.find(function (n) { return n.id === currentNoteId; });
    if (!note) return;
    var title = note.title || 'untitled';

    var content, filename, mime;
    if (format === 'md') {
        content = note.content;
        filename = title + '.md';
        mime = 'text/markdown';
    } else if (format === 'txt') {
        content = note.title + '\n\n' + note.content.replace(/<[^>]+>/g, '');
        filename = title + '.txt';
        mime = 'text/plain';
    } else if (format === 'json') {
        content = JSON.stringify(note, null, 2);
        filename = title + '.json';
        mime = 'application/json';
    } else {
    var html = processContent(note.content);
        var exportCSS = 'body{font-family:Georgia,serif;max-width:800px;margin:40px auto;padding:0 20px;line-height:1.7;color:#1a1a2e}'
            + 'h1,h2,h3{font-family:sans-serif}'
            + 'pre{background:#f4f4f4;padding:12px;border-radius:6px;overflow-x:auto}'
            + 'code{font-family:monospace;background:#f4f4f4;padding:2px 4px;border-radius:3px}'
            + 'blockquote{border-left:4px solid #7c6aff;padding:6px 14px;background:#f8f4ff}'
            + 'table{border-collapse:collapse;width:100%} th,td{border:1px solid #ddd;padding:8px}'
            + 'mark{background:#ffeb3b}';
        content = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="UTF-8">\n'
            + '<title>' + escH(title) + '</title>\n'
            + '<style>\n' + exportCSS + '\n</style>\n</head>\n<body>\n'
            + '<h1>' + escH(title) + '</h1>\n'
            + html + '\n</body></html>';
        filename = title + '.html';
        mime = 'text/html';
    }

    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
    toast('Exported as ' + format.toUpperCase());
}

/* ============================================================
   IMPORT
============================================================ */
function importFile(file) {
    var reader = new FileReader();
    reader.onload = function (e) {
        var content = e.target.result;
        var isHTML = file.name.endsWith('.html');
        var note = createNote(isHTML ? 'html' : 'md');
        note.title = file.name.replace(/\.[^.]+$/, '');
        note.content = content;
        notes.unshift(note);
        saveNotes();
        renderNoteList();
        renderTagsRow();
        openNote(note.id);
        toast('Imported: ' + file.name);
    };
    reader.readAsText(file);
}

/* ============================================================
   INLINE SEARCH
============================================================ */
function openInlineSearch() {
    document.getElementById('inline-search-bar').classList.add('open');
    document.getElementById('inline-search-input').focus();
}

function closeInlineSearch() {
    document.getElementById('inline-search-bar').classList.remove('open');
    clearSearchHighlights();
    document.getElementById('inline-search-input').value = '';
    searchMatches = []; searchCurrent = 0;
    document.getElementById('inline-search-count').textContent = '-';
}

function runInlineSearch(query) {
    clearSearchHighlights();
    if (!query) { document.getElementById('inline-search-count').textContent = '-'; return; }

    var pane = document.getElementById('preview-pane');
    var walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
    var nodes = [];
    var node;
    while ((node = walker.nextNode())) nodes.push(node);

    searchMatches = [];
    var re = new RegExp(escRe(query), 'gi');

    nodes.forEach(function (tn) {
        var parent = tn.parentNode;
        if (parent.closest('.read-actions, #toc-sidebar')) return;
        var text = tn.textContent;
        if (!re.test(text)) return;
        re.lastIndex = 0;
        var frag = document.createDocumentFragment();
        var last = 0, m;
        while ((m = re.exec(text)) !== null) {
            if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
            var span = document.createElement('span');
            span.className = 'search-highlight';
            span.textContent = m[0];
            searchMatches.push(span);
            frag.appendChild(span);
            last = m.index + m[0].length;
        }
        if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
        parent.replaceChild(frag, tn);
    });

    searchCurrent = 0;
    highlightCurrentMatch();
    document.getElementById('inline-search-count').textContent =
        searchMatches.length ? (searchCurrent + 1) + '/' + searchMatches.length : '0 found';
}

function highlightCurrentMatch() {
    searchMatches.forEach(function (s, i) { s.classList.toggle('current', i === searchCurrent); });
    if (searchMatches[searchCurrent]) {
        searchMatches[searchCurrent].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    document.getElementById('inline-search-count').textContent =
        searchMatches.length ? (searchCurrent + 1) + '/' + searchMatches.length : '0 found';
}

function clearSearchHighlights() {
    document.querySelectorAll('#preview-pane .search-highlight').forEach(function (span) {
        span.replaceWith(document.createTextNode(span.textContent));
    });
    document.getElementById('preview-pane').normalize();
}

/* ============================================================
   GLOBAL SEARCH
============================================================ */
function globalSearch(q) {
    sidebarQuery = q;
    renderNoteList();
}

/* ============================================================
   IMAGE ZOOM
============================================================ */
function openImgZoom(src) {
    document.getElementById('img-zoom-img').src = src;
    document.getElementById('img-zoom-overlay').classList.add('open');
}

/* ============================================================
   CONTEXT MENU
============================================================ */
function showContextMenu(e, id) {
    e.preventDefault();
    contextNoteId = id;
    var menu = document.getElementById('context-menu');
    menu.style.top = Math.min(e.clientY, window.innerHeight - 160) + 'px';
    menu.style.left = Math.min(e.clientX, window.innerWidth - 180) + 'px';
    menu.classList.add('open');
}

document.addEventListener('click', function () { document.getElementById('context-menu').classList.remove('open'); });

document.getElementById('context-menu').addEventListener('click', function (e) {
    var item = e.target.closest('.ctx-item');
    if (!item) return;
    var action = item.dataset.action;
    
    // Get all selected notes (including the one right-clicked)
    var notesToProcess = selectedItems.length > 0 ? selectedItems : [contextNoteId];
    
    if (action === 'open') {
        openNote(contextNoteId);
        selectedItems = [];
        renderNoteList();
    }
    if (action === 'pin') {
        notesToProcess.forEach(function(nid) { togglePin(nid); });
        selectedItems = [];
        renderNoteList();
    }
    if (action === 'move') {
        if (notesToProcess.length > 1) {
            openMultiMoveModal(notesToProcess);
        } else {
            openMoveModal(contextNoteId);
        }
    }
    if (action === 'duplicate') {
        notesToProcess.forEach(function(nid) { duplicateNote(nid); });
        selectedItems = [];
        renderNoteList();
    }
    if (action === 'url') { navigator.clipboard.writeText(getNoteUrl(contextNoteId)).then(function () { toast('URL copied!', 'success'); }); }
    if (action === 'export') { currentNoteId = contextNoteId; openModal('export-modal'); }
    if (action === 'delete') {
        if (notesToProcess.length > 1) {
            if (!confirm('Delete ' + notesToProcess.length + ' notes?')) return;
            notesToProcess.forEach(function(nid) { 
                notes = notes.filter(function(n) { return n.id !== nid; }); 
            });
            saveNotes();
            if (notesToProcess.indexOf(currentNoteId) !== -1) {
                currentNoteId = null;
                document.getElementById('editor-area').classList.remove('visible');
                document.getElementById('no-note').classList.remove('hidden');
                history.replaceState(null, '', location.pathname);
            }
            selectedItems = [];
            renderNoteList();
            renderTagsRow();
            toast('Deleted ' + notesToProcess.length + ' notes', 'error');
        } else {
            confirmDelete(contextNoteId);
        }
    }
});

var contextFolderId = null;

function showFolderContextMenu(e, folderId) {
    e.preventDefault();
    contextFolderId = folderId;
    var menu = document.getElementById('folder-context-menu');
    menu.style.top = Math.min(e.clientY, window.innerHeight - 160) + 'px';
    menu.style.left = Math.min(e.clientX, window.innerWidth - 180) + 'px';
    menu.classList.add('open');
}

document.addEventListener('click', function () { 
    document.getElementById('folder-context-menu').classList.remove('open'); 
});

document.getElementById('folder-context-menu').addEventListener('click', function (e) {
    var item = e.target.closest('.ctx-item');
    if (!item) return;
    var action = item.dataset.action;
    
    // Get all selected folders
    var foldersToProcess = selectedItems.filter(function(id) { return id.startsWith('folder:'); }).map(function(id) { return id.replace('folder:', ''); });
    if (foldersToProcess.length === 0) foldersToProcess = [contextFolderId];
    
    if (action === 'folder-rename') {
        openFolderModal('rename', contextFolderId);
    }
    if (action === 'folder-new-subfolder') {
        pendingFolderAction = { mode: 'new', folderId: null, parentId: contextFolderId };
        document.getElementById('folder-modal-title').textContent = 'New Subfolder';
        document.getElementById('folder-confirm-btn').textContent = 'Create';
        document.getElementById('folder-name-input').value = '';
        document.getElementById('folder-parent-select').style.display = 'none';
        document.getElementById('folder-parent-select').previousElementSibling.style.display = 'none';
        openModal('folder-modal');
        setTimeout(function () { document.getElementById('folder-name-input').focus(); }, 60);
    }
    if (action === 'folder-move') {
        openFolderMoveModal(contextFolderId);
    }
    if (action === 'folder-delete') {
        if (foldersToProcess.length > 1) {
            if (!confirm('Delete ' + foldersToProcess.length + ' folders? Notes become Unfiled.')) return;
            foldersToProcess.forEach(function(fid) {
                notes.forEach(function (n) { if (n.folderId === fid) n.folderId = null; });
                folders.forEach(function(f) { if (f.parentId === fid) f.parentId = null; });
                folders = folders.filter(function (f) { return f.id !== fid; });
            });
            saveNotes(); saveFolders(); renderNoteList(); toast('Deleted ' + foldersToProcess.length + ' folders');
            selectedItems = [];
        } else {
            var fid = contextFolderId;
            if (!confirm('Delete folder? Notes become Unfiled.')) return;
            notes.forEach(function (n) { if (n.folderId === fid) n.folderId = null; });
            folders.forEach(function(f) { if (f.parentId === fid) f.parentId = null; });
            folders = folders.filter(function (f) { return f.id !== fid; });
            saveNotes(); saveFolders(); renderNoteList(); toast('Folder deleted');
            selectedItems = [];
        }
    }
});

function openFolderMoveModal(folderId) {
    var folder = folders.find(function (f) { return f.id === folderId; }); if (!folder) return;
    var list = document.getElementById('folder-select-list');
    
    // Update modal title
    var moveModalTitle = document.querySelector('#move-modal .modal-header h3');
    if (moveModalTitle) moveModalTitle.textContent = 'Move Folder';
    var html = '<div class="folder-select-item' + (!folder.parentId ? ' fsi-active' : '') + '" data-movefolder="__root__"><i class="fa-solid fa-house"></i> Root level</div>';
    
    var rootFolders = folders.filter(function(f) { return !f.parentId && f.id !== folderId; });
    rootFolders.forEach(function(f) {
        html += renderFolderSelectItemForMove(f, folder.parentId, folderId);
    });
    
    list.innerHTML = html;
    list.querySelectorAll('[data-movefolder]').forEach(function (el) {
        el.addEventListener('click', function () {
            var targetParentId = el.dataset.movefolder === '__root__' ? null : el.dataset.movefolder;
            
            // Prevent circular reference
            var isChild = function(parentId, childId) {
                if (!parentId) return false;
                if (parentId === childId) return true;
                var child = folders.find(function(f) { return f.id === childId; });
                return child && isChild(parentId, child.parentId);
            };
            
            if (targetParentId && isChild(targetParentId, folderId)) {
                toast('Cannot move folder into itself', 'error');
                return;
            }
            
            folder.parentId = targetParentId;
            saveFolders(); renderNoteList(); closeModal('move-modal');
            var fname = targetParentId ? (folders.find(function (f) { return f.id === targetParentId; }) || { name: '?' }).name : 'Root level';
            toast('Moved to ' + fname);
        });
    });
    openModal('move-modal');
}

function renderFolderSelectItemForMove(folder, currentParentId, excludeId) {
    var depth = getFolderDepth(folder.id);
    var indent = depth * 16;
    var html = '<div class="folder-select-item' + (currentParentId === folder.id ? ' fsi-active' : '') + '" data-movefolder="' + folder.id + '" style="padding-left:' + indent + 'px"><i class="fa-solid fa-folder" style="color:var(--gold)"></i> ' + escH(folder.name) + '</div>';
    
    var childFolders = folders.filter(function(f) { return f.parentId === folder.id && f.id !== excludeId; });
    childFolders.forEach(function(child) {
        html += renderFolderSelectItemForMove(child, currentParentId, excludeId);
    });
    
    return html;
}

/* ============================================================
   MODAL HELPERS
============================================================ */
function openModal(id) {
    document.getElementById(id).classList.add('open');
}
function closeModal(id) {
    document.getElementById(id).classList.remove('open');
}

document.querySelectorAll('[data-close]').forEach(function (btn) { btn.addEventListener('click', function () { closeModal(btn.dataset.close); }); });
document.querySelectorAll('.modal-overlay').forEach(function (ov) { ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(ov.id); }); });

/* ============================================================
   TOAST
============================================================ */
function toast(msg, type = 'success') {
    var el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    document.getElementById('toast-container').appendChild(el);
    setTimeout(function () { el.remove(); }, 2500);
}

/* ============================================================
   STATS
============================================================ */
function showStats() {
    var total = notes.length;
    var totalWords = notes.reduce(function (s, n) { return s + (n.content.trim() ? n.content.trim().split(/\s+/).length : 0); }, 0);
    var pinned = notes.filter(function (n) { return n.pinned; }).length;
    var allTags = []; notes.forEach(function (n) { n.tags.forEach(function (t) { if (allTags.indexOf(t) === -1) allTags.push(t); }); });

    document.getElementById('stats-grid').innerHTML =
        '<div class="stat-card"><div class="stat-val">' + total + '</div><div class="stat-lbl">Notes</div></div>'
        + '<div class="stat-card"><div class="stat-val">' + totalWords.toLocaleString() + '</div><div class="stat-lbl">Words</div></div>'
        + '<div class="stat-card"><div class="stat-val">' + folders.length + '</div><div class="stat-lbl">Folders</div></div>'
        + '<div class="stat-card"><div class="stat-val">' + pinned + '</div><div class="stat-lbl">Pinned</div></div>';

    var statsTagsEl = document.getElementById('stats-tags-section');
    if (statsTagsEl) {
        statsTagsEl.innerHTML = allTags.length
            ? '<div style="font-size:.8rem;color:var(--text2);margin-bottom:8px">Tags</div>'
            + '<div style="display:flex;flex-wrap:wrap;gap:5px">' + allTags.map(function (t) { return '<span class="tag-chip">' + escH(t) + '</span>'; }).join('') + '</div>'
            : '';
    }

    openModal('stats-modal');
}

/* ============================================================
   SETTINGS APPLY
============================================================ */
function applySettings() {
    document.documentElement.setAttribute('data-theme', settings.theme);
    var thTog = document.getElementById('theme-toggle');
    var asTog = document.getElementById('autosave-toggle');
    var spTog = document.getElementById('spellcheck-toggle');
    var ed = document.getElementById('raw-editor');
    var fsR = document.getElementById('font-size-range');
    var lhR = document.getElementById('line-height-range');
    var ffS = document.getElementById('font-family-select');
    var efsR = document.getElementById('editor-font-size-range');
    if (thTog) thTog.checked = settings.theme === 'light';
    if (asTog) asTog.checked = settings.autosave;
    if (spTog) spTog.checked = settings.spellcheck;
    if (ed) ed.spellcheck = settings.spellcheck;
    if (fsR) fsR.value = settings.fontSize;
    if (lhR) lhR.value = settings.lineHeight;
    if (ffS) ffS.value = settings.fontFamily || 'Literata';
    if (efsR) efsR.value = settings.editorFontSize || 1;
    document.documentElement.style.setProperty('--read-fs', settings.fontSize + 'rem');
    document.documentElement.style.setProperty('--read-lh', settings.lineHeight);
    if (ed) {
        var fontFamily = settings.fontFamily || 'Literata';
        if (fontFamily === 'BoutrosNewsH1-Bold' || fontFamily === 'PNU-Bold' || fontFamily === 'Monadi') {
            ed.style.fontFamily = "'" + fontFamily + "', sans-serif";
        } else {
            ed.style.fontFamily = fontFamily + ', serif';
        }
        ed.style.fontSize = (settings.editorFontSize || 1) + 'rem';
    }
    var hljsLink = document.getElementById('hljs-theme');
    if (hljsLink) hljsLink.href = settings.theme === 'light'
        ? 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/styles/github.min.css'
        : 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/styles/atom-one-dark.min.css';
    
    var pcInput = document.getElementById('primary-color');
    if (pcInput) pcInput.value = settings.primaryColor || '#7c6aff';
    document.documentElement.style.setProperty('--accent', settings.primaryColor || '#7c6aff');
    document.documentElement.style.setProperty('--accent2', adjustColorBrightness(settings.primaryColor || '#7c6aff', 30));
    document.documentElement.style.setProperty('--accent3', adjustColorBrightness(settings.primaryColor || '#7c6aff', 60));
}

/* ============================================================
   MOBILE SIDEBAR
============================================================ */
function openMobileSidebar() {
    document.getElementById('sidebar').classList.add('mobile-open');
    document.getElementById('sidebar-overlay').classList.add('open');
}
function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('mobile-open');
    document.getElementById('sidebar-overlay').classList.remove('open');
}


/* ============================================================
   GLOBAL DRAG-DROP FOR FILE IMPORT
============================================================ */
function setupGlobalDrop() {
    var overlay = document.getElementById('global-drop-overlay');
    var counter = 0;
    document.addEventListener('dragenter', function (e) {
        if (e.dataTransfer && e.dataTransfer.types && e.dataTransfer.types.indexOf('Files') !== -1) {
            counter++;
            overlay.style.display = 'flex';
        }
    });
    document.addEventListener('dragleave', function () {
        counter--;
        if (counter <= 0) { counter = 0; overlay.style.display = 'none'; }
    });
    document.addEventListener('dragover', function (e) { e.preventDefault(); });
    document.addEventListener('drop', function (e) {
        e.preventDefault();
        counter = 0; overlay.style.display = 'none';
        if (e.target.closest('#note-list')) return;
        var files = Array.from(e.dataTransfer.files);
        var imported = 0;
        files.forEach(function (f) {
            if (f.name.match(/\.(md|txt|html)$/i)) { importFile(f); imported++; }
        });
        if (imported) toast('Imported ' + imported + ' file(s)', 'success');
    });
}

/* ============================================================
   URL KEY
============================================================ */
function getNoteUrl(id) { return location.href.split('#')[0] + '#note=' + id; }
function checkUrlHash() {
    var m = location.hash.match(/[#&]note=([a-z0-9]+)/i);
    if (m) {
        var n = notes.find(function (x) { return x.id === m[1]; });
        if (n) { openNote(n.id); return true; }
        toast('Note not found for this URL', 'error');
    }
    return false;
}
window.addEventListener('hashchange', checkUrlHash);

/* ============================================================
   HELPERS / URL KEY
============================================================ */
// escH, escRe, download, uid defined in state block above

/* ============================================================
   EVENT LISTENERS
============================================================ */
window.addEventListener('DOMContentLoaded', async function () {
    await loadAll();
    applySettings();
    renderNoteList();
    renderTagsRow();
    setupGlobalDrop();

    // URL hash open
    if (!checkUrlHash() && notes.length) openNote(notes[0].id);

    // New note
    document.getElementById('new-note-btn').addEventListener('click', function () { newNote('md'); });

    // New folder
    var nfBtn = document.getElementById('new-folder-btn');
    if (nfBtn) nfBtn.addEventListener('click', function () { openFolderModal('new', null); });

    // Folder modal confirm
    var fcBtn = document.getElementById('folder-confirm-btn');
    if (fcBtn) { fcBtn.addEventListener('click', confirmFolderAction); document.getElementById('folder-name-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') confirmFolderAction(); }); }

    // URL key button
    var copyUrlBtn = document.getElementById('copy-url-btn');
    if (copyUrlBtn) copyUrlBtn.addEventListener('click', function () { navigator.clipboard.writeText(getNoteUrl(currentNoteId)).then(function () { toast('URL copied!', 'success'); }); });
    var urlDisp = document.getElementById('url-key-display');
    if (urlDisp) urlDisp.addEventListener('click', function () { navigator.clipboard.writeText(urlDisp.textContent).then(function () { toast('URL copied!', 'success'); }); });

    // Move note button

    // Export all
    var exAllBtn = document.getElementById('export-all-btn');
    if (exAllBtn) exAllBtn.addEventListener('click', exportAll);

    // Export as folder
    var exFolderBtn = document.getElementById('export-folder-btn');
    if (exFolderBtn) exFolderBtn.addEventListener('click', exportAsFolder);

    // Import all
    var impAllBtn = document.getElementById('import-all-btn');
    var impAllInp = document.getElementById('import-all-input');
    if (impAllBtn) impAllBtn.addEventListener('click', function () { impAllInp.click(); });
    if (impAllInp) impAllInp.addEventListener('change', function (e) { if (e.target.files[0]) importAll(e.target.files[0]); e.target.value = ''; });

    // Import from folder
    var impFolderBtn = document.getElementById('import-folder-btn');
    var impFolderInp = document.getElementById('import-folder-input');
    if (impFolderBtn) impFolderBtn.addEventListener('click', function () { impFolderInp.click(); });
    if (impFolderInp) impFolderInp.addEventListener('change', function (e) { if (e.target.files[0]) importFromFolder(e.target.files[0]); e.target.value = ''; });

    // Import single
    var impSingleBtn = document.getElementById('import-single-btn');
    if (impSingleBtn) impSingleBtn.addEventListener('click', function () { document.getElementById('import-file-input').click(); });

    // Shortcuts modal
    var scBtn = document.getElementById('shortcuts-btn');
    if (scBtn) scBtn.addEventListener('click', function () { openModal('shortcuts-modal'); });

    // Title input
    document.getElementById('note-title-input').addEventListener('input', triggerAutoSave);

    // Raw editor
    var rawEditor = document.getElementById('raw-editor');
    rawEditor.addEventListener('input', function () {
        triggerAutoSave();
        updateWordCount();
        var wrap = document.getElementById('editor-wrap');
        if (wrap.classList.contains('split') || wrap.classList.contains('preview-mode')) renderPreview();
    });

    // Initialize blocks and links
    initBlocksAndLinks(rawEditor);

    // Tag input
    document.getElementById('tag-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); saveCurrentNote(); }
    });

    // Mode toggle
    document.querySelectorAll('.mode-btn').forEach(function (btn) {
        btn.addEventListener('click', function () { setEditorMode(btn.dataset.mode); });
    });

    // Format buttons
    document.querySelectorAll('.fmt-btn').forEach(function (btn) {
        btn.addEventListener('click', function () { applyFormat(btn.dataset.fmt); });
    });

    // Delete
    document.getElementById('delete-confirm-btn').addEventListener('click', function () { if (pendingDeleteId) { deleteNote(pendingDeleteId); closeModal('delete-modal'); } });

    // Export
    document.getElementById('export-confirm-btn').addEventListener('click', function () { exportNote(document.getElementById('export-format').value); closeModal('export-modal'); });

    // Import
    var impSingle = document.getElementById('import-file-input');
    if (impSingle) impSingle.addEventListener('change', function (e) { if (e.target.files[0]) { importFile(e.target.files[0]); e.target.value = ''; } });

    // Settings
    document.getElementById('settings-btn').addEventListener('click', function () { openModal('settings-modal'); });
    document.getElementById('theme-toggle').addEventListener('change', function (e) { settings.theme = e.target.checked ? 'light' : 'dark'; applySettings(); saveSettings(); });
    document.getElementById('autosave-toggle').addEventListener('change', function (e) { settings.autosave = e.target.checked; saveSettings(); });
    document.getElementById('spellcheck-toggle').addEventListener('change', function (e) { settings.spellcheck = e.target.checked; document.getElementById('raw-editor').spellcheck = e.target.checked; saveSettings(); });
    document.getElementById('font-size-range').addEventListener('input', function (e) { settings.fontSize = parseFloat(e.target.value); document.documentElement.style.setProperty('--read-fs', settings.fontSize + 'rem'); saveSettings(); });
    document.getElementById('line-height-range').addEventListener('input', function (e) { settings.lineHeight = parseFloat(e.target.value); document.documentElement.style.setProperty('--read-lh', settings.lineHeight); saveSettings(); });
    document.getElementById('font-family-select').addEventListener('change', function (e) { settings.fontFamily = e.target.value; var ed = document.getElementById('raw-editor'); if (ed) { var fontFamily = settings.fontFamily || 'Literata'; if (fontFamily === 'BoutrosNewsH1-Bold' || fontFamily === 'PNU-Bold' || fontFamily === 'Monadi') { ed.style.fontFamily = "'" + fontFamily + "', sans-serif"; } else { ed.style.fontFamily = fontFamily + ', serif'; } } saveSettings(); });
    document.getElementById('editor-font-size-range').addEventListener('input', function (e) { settings.editorFontSize = parseFloat(e.target.value); var ed = document.getElementById('raw-editor'); if (ed) ed.style.fontSize = settings.editorFontSize + 'rem'; saveSettings(); });
    document.getElementById('primary-color').addEventListener('input', function (e) { settings.primaryColor = e.target.value; document.documentElement.style.setProperty('--accent', settings.primaryColor); document.documentElement.style.setProperty('--accent2', adjustColorBrightness(settings.primaryColor, 30)); document.documentElement.style.setProperty('--accent3', adjustColorBrightness(settings.primaryColor, 60)); saveSettings(); });
    document.getElementById('reset-settings-btn').addEventListener('click', function () {
        if (confirm('Reset all settings to default?')) {
            settings = {
                theme: 'dark', autosave: true, spellcheck: false,
                fontSize: 1.05, lineHeight: 1.75, fontFamily: 'Literata', editorFontSize: 1, primaryColor: '#7c6aff'
            };
            saveSettings();
            applySettings();
            toast('Settings reset to default');
        }
    });
    
    document.getElementById('clear-all-btn').addEventListener('click', function () {
        closeModal('settings-modal');
        openModal('delete-all-modal');
        document.getElementById('delete-confirm-input').value = '';
        document.getElementById('confirm-delete-all-btn').disabled = true;
        setTimeout(function() { document.getElementById('delete-confirm-input').focus(); }, 100);
    });
    
    document.getElementById('delete-confirm-input').addEventListener('input', function(e) {
        var confirmBtn = document.getElementById('confirm-delete-all-btn');
        confirmBtn.disabled = e.target.value != '666';
    });
    
    document.getElementById('confirm-delete-all-btn').addEventListener('click', function() {
        var inputVal = document.getElementById('delete-confirm-input').value;
        if (inputVal === '666') {
            notes = []; folders = [];
            currentNoteId = null;
            saveNotes(); saveFolders();
            renderNoteList(); renderTagsRow();
            document.getElementById('editor-area').classList.remove('visible');
            document.getElementById('no-note').classList.remove('hidden');
            history.replaceState(null, '', location.pathname);
            closeModal('delete-all-modal');
            toast('All data cleared', 'error');
        }
    });
    
    document.getElementById('delete-confirm-input').addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && e.target.value === '666') {
            document.getElementById('confirm-delete-all-btn').click();
        }
    });

    // Stats
    document.getElementById('stats-btn').addEventListener('click', showStats);

    // Sidebar toggle
    document.getElementById('sidebar-toggle-btn').addEventListener('click', function () {
        if (window.innerWidth <= 768) { var o = document.getElementById('sidebar').classList.contains('mobile-open'); if (o) closeMobileSidebar(); else openMobileSidebar(); }
        else document.getElementById('app').classList.toggle('sidebar-collapsed');
    });
    var sbOv = document.getElementById('sidebar-overlay');
    if (sbOv) sbOv.addEventListener('click', closeMobileSidebar);

    // Filter buttons
    document.querySelectorAll('.filter-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            activeFilter = btn.dataset.filter; activeTag = null;
            document.querySelectorAll('.filter-btn').forEach(function (b) { b.classList.remove('active'); });
            btn.classList.add('active');
            renderTagsRow(); renderNoteList();
        });
    });

    // Sidebar search
    document.getElementById('sidebar-search').addEventListener('input', function (e) {
        sidebarQuery = e.target.value; renderNoteList();
    });

    // Global search
    document.getElementById('global-search').addEventListener('input', function (e) { sidebarQuery = e.target.value; renderNoteList(); });
    document.getElementById('global-search').addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.target.value = ''; sidebarQuery = ''; renderNoteList(); } });

    // Reader toolbar
    document.getElementById('reader-toolbar-toggle').addEventListener('click', function () { document.getElementById('reader-tools').classList.toggle('open'); });
    document.getElementById('rt-toc').addEventListener('click', function () {
        document.getElementById('toc-sidebar').classList.toggle('open');
        if (document.getElementById('toc-sidebar').classList.contains('open')) renderPreview();
    });
    document.getElementById('toc-close').addEventListener('click', function () { document.getElementById('toc-sidebar').classList.remove('open'); });
    document.getElementById('rt-search').addEventListener('click', function () { setEditorMode('preview'); renderPreview(); openInlineSearch(); });
    document.getElementById('rt-print').addEventListener('click', function () { setEditorMode('preview'); renderPreview(); setTimeout(window.print, 200); });
    document.getElementById('rt-fullscreen').addEventListener('click', function () { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); });
    document.getElementById('rt-font-plus').addEventListener('click', function () { settings.fontSize = Math.min(1.6, settings.fontSize + 0.05); document.documentElement.style.setProperty('--read-fs', settings.fontSize + 'rem'); document.getElementById('font-size-range').value = settings.fontSize; saveSettings(); });
    document.getElementById('rt-font-minus').addEventListener('click', function () { settings.fontSize = Math.max(0.7, settings.fontSize - 0.05); document.documentElement.style.setProperty('--read-fs', settings.fontSize + 'rem'); document.getElementById('font-size-range').value = settings.fontSize; saveSettings(); });
    document.getElementById('rt-lh-plus').addEventListener('click', function () { settings.lineHeight = Math.min(2.5, settings.lineHeight + 0.1); document.documentElement.style.setProperty('--read-lh', settings.lineHeight); document.getElementById('line-height-range').value = settings.lineHeight; saveSettings(); });
    document.getElementById('rt-lh-minus').addEventListener('click', function () { settings.lineHeight = Math.max(1.2, settings.lineHeight - 0.1); document.documentElement.style.setProperty('--read-lh', settings.lineHeight); document.getElementById('line-height-range').value = settings.lineHeight; saveSettings(); });
    document.getElementById('rt-copy').addEventListener('click', function () {
        var note = notes.find(function (n) { return n.id === currentNoteId; });
        if (!note) return;
        navigator.clipboard.writeText(note.content).then(function () { toast('Copied!', 'success'); });
    });

    var rtFocusBtn = document.getElementById('rt-focus');
    if (rtFocusBtn) rtFocusBtn.addEventListener('click', function () {
        var collapsed = document.getElementById('app').classList.toggle('sidebar-collapsed');
        var tb = document.getElementById('note-toolbar');
        var bc = document.getElementById('note-breadcrumb');
        if (collapsed) { if (tb) tb.style.display = 'none'; if (bc) bc.style.display = 'none'; rtFocusBtn.style.color = 'var(--accent)'; toast('Focus mode on', 'info'); }
        else { if (tb) tb.style.display = ''; if (bc) bc.style.display = ''; rtFocusBtn.style.color = ''; toast('Focus mode off', 'info'); }
    });

    var rtUrlBtn = document.getElementById('rt-url');
    if (rtUrlBtn) rtUrlBtn.addEventListener('click', function () {
        if (!currentNoteId) return;
        navigator.clipboard.writeText(getNoteUrl(currentNoteId)).then(function () { toast('Note URL copied!', 'success'); });
    });

    // Inline search events
    document.getElementById('inline-search-input').addEventListener('input', function (e) { runInlineSearch(e.target.value); });
    document.getElementById('inline-search-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { searchCurrent = (searchCurrent + 1) % Math.max(1, searchMatches.length); highlightCurrentMatch(); }
        if (e.key === 'Escape') closeInlineSearch();
    });
    document.getElementById('search-next').addEventListener('click', function () { if (!searchMatches.length) return; searchCurrent = (searchCurrent + 1) % searchMatches.length; highlightCurrentMatch(); });
    document.getElementById('search-prev').addEventListener('click', function () { if (!searchMatches.length) return; searchCurrent = (searchCurrent - 1 + searchMatches.length) % searchMatches.length; highlightCurrentMatch(); });
    document.getElementById('inline-search-close').addEventListener('click', closeInlineSearch);

    // Image zoom
    document.getElementById('img-zoom-overlay').addEventListener('click', function () { document.getElementById('img-zoom-overlay').classList.remove('open'); });
    document.getElementById('img-zoom-close').addEventListener('click', function () { document.getElementById('img-zoom-overlay').classList.remove('open'); });

    // Keyboard shortcuts
    document.addEventListener('keydown', function (e) {
        var cm = e.ctrlKey || e.metaKey;
        if (cm && e.key === 'n') { e.preventDefault(); newNote('md'); }
        if (cm && e.key === 's') { e.preventDefault(); saveCurrentNote(); }
        if (cm && e.key === 'f') { e.preventDefault(); openInlineSearch(); }
        if (cm && e.key === 'p') { e.preventDefault(); setEditorMode('preview'); renderPreview(); setTimeout(window.print, 200); }
        if (cm && e.key === 'd') { e.preventDefault(); settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; applySettings(); saveSettings(); }
        if (cm && e.key === '/') { e.preventDefault(); document.getElementById('app').classList.toggle('sidebar-collapsed'); }
        if (cm && e.key === 'e') {
            e.preventDefault();
            var modes = ['edit', 'split', 'preview'];
            var cur = document.querySelector('.mode-btn.active');
            var curMode = cur ? cur.dataset.mode : 'edit';
            setEditorMode(modes[(modes.indexOf(curMode) + 1) % 3]);
        }
        if (cm && e.key === 'b') { e.preventDefault(); applyFormat('bold'); }
        if (cm && e.key === 'i') { e.preventDefault(); applyFormat('italic'); }
        if (cm && e.key === 'k') { e.preventDefault(); applyFormat('link'); }
        if (e.key === 'Escape') {
            closeInlineSearch();
            document.getElementById('toc-sidebar').classList.remove('open');
            document.getElementById('img-zoom-overlay').classList.remove('open');
            document.getElementById('context-menu').classList.remove('open');
            document.getElementById('folder-context-menu').classList.remove('open');
        }
    });

    // Global file drag-drop setup
    setupGlobalDrop();
});
