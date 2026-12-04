// Based on Favorites Bar by Gaku (MIT).
const Addon_Id = "favoritestree_mr";
const ja = /^ja/i.test(await GetLangId());
const label = function (en, jp) { return ja ? jp : en; };
if (window.Addon == 1) {
	const options = await GetAddonElement(Addon_Id);
	const newTab = GetNum(options.getAttribute("NewTab"));
	const middleClick = !GetNum(options.getAttribute("DisableMiddleClick"));
	const doubleCollapse = GetNum(options.getAttribute("DoubleCollapse"));
	const iconSize = Math.max(12, Math.min(64, GetNum(options.getAttribute("FavoritesTreeMRIconSize")) ||
		GetNum(options.getAttribute("IconSize")) || 20));
	const alternatingRows = GetNum(options.getAttribute("AlternatingRows"));
	const recursiveStars = GetNum(options.getAttribute("RecursiveStars"));
	const startup = String(options.getAttribute("StartupView") || "expanded");
	let savedView;
	try {
		savedView = JSON.parse(String(await te.Data.Conf_FavoritesTreeMRView || "{}"));
	} catch (e) {
		savedView = {};
	}
	const panel = document.createElement("div");
	panel.id = Addon_Id;
	panel.className = "pane";
	panel.style.cssText = "height:100%; overflow:auto;";
	const notify = function (message) {
		MessageBox(message, label("Favorites tree", "お気に入りツリー"), MB_OK);
	};
	const sortBar = document.createElement("div");
	sortBar.style.cssText = "background-color:#f0f0f0; padding:2px; line-height:normal;";
	const searchBar = document.createElement("div");
	searchBar.style.cssText = "display:flex; gap:3px; padding:2px; background-color:#f0f0f0;";
	const searchInput = document.createElement("input");
	searchInput.type = "search";
	searchInput.placeholder = label("Search favorites", "お気に入りを検索");
	searchInput.setAttribute("aria-label", searchInput.placeholder);
	searchInput.style.cssText = "flex:1; min-width:0;";
	searchBar.appendChild(searchInput);
	const toolbarButtonStyle = "font:inherit; box-sizing:border-box; height:2em; line-height:normal; vertical-align:middle; padding:0 6px; margin:1px 3px 1px 0; cursor:pointer;";
	const modes = ["manual", "name", "name-desc", "folders", "folders-desc"];
	const sortLabels = [
		label("Manual order", "設定順"),
		label("Name (ascending)", "名前順（昇順）"),
		label("Name (descending)", "名前順（降順）"),
		label("Folders first (ascending)", "フォルダ優先（昇順）"),
		label("Folders first (descending)", "フォルダ優先（降順）")
	];
	let sort = String(await te.Data.Conf_FavoritesTreeMRSort || "manual");
	let folderMode = startup == "folder" || startup == "restore" && savedView.mode == "folder";
	let currentFolder = -1;
	let startupPending = true;
	let expanded = {};
	let history = [{ folder: -1, query: "", starred: false }];
	let historyIndex = 0;
	const breadcrumb = document.createElement("div");
	if (modes.indexOf(sort) < 0) {
		sort = "manual";
	}
	const tree = document.createElement("div");
	tree.setAttribute("aria-label", label("Favorites tree", "お気に入りツリー"));
	const blank = document.createElement("div");
	blank.style.height = "24px";
	const flat = "appearance:none; -webkit-appearance:none; background:transparent; border:0; border-radius:0; padding:0 3px; margin:0; color:inherit; font:inherit; vertical-align:middle; cursor:pointer;";

	const button = function (parent, text, action) {
		const el = document.createElement("button");
		el.type = "button";
		el.style.cssText = flat;
		el.innerText = text;
		el.onclick = action;
		parent.appendChild(el);
		return el;
	};
	const folderIcon = await GetImgTag({ src: "folder:closed" }, iconSize);
	let dropTargets = {};
	let folderControls = {};
	let selected = {};
	let picks = {};
	let anchor = null;
	let marked;
	let markedEdge;
	let view;
	let pending = false;
	let generation = 0;
	let dragSelection = null;
	let starredOnly = false;
	let groupsByIndex = {};

	const applyFilter = function () {
		if (!view) return;
		const query = searchInput.value.toLocaleLowerCase();
		const filtering = !!query || starredOnly;
		const matches = {};
		for (let i = view.rows.length - 1; i >= 0; --i) {
			const row = view.rows[i];
			const ownMatch = (!query || row.title.toLocaleLowerCase().indexOf(query) >= 0) &&
				(!starredOnly || row.starred);
			if (ownMatch || matches[row.index]) {
				matches[row.index] = true;
				if (!folderMode && row.parent >= 0) matches[row.parent] = true;
			}
			const group = groupsByIndex[row.index];
			if (group) group.style.display = !filtering || matches[row.index] ? "" : "none";
			const control = folderControls[row.index];
			if (control && !folderMode) {
				const opened = filtering ? !!matches[row.index] : !!expanded[row.index];
				control.descendants.style.display = opened ? "" : "none";
				control.toggle.innerHTML = opened ? BUTTONS.opened : BUTTONS.closed;
				control.toggle.setAttribute("aria-expanded", String(opened));
			}
		}
		updateRowColors();
		updateDropTargets();
	};

	const saveView = function () {
		if (!view) return;
		te.Data.Conf_FavoritesTreeMRView = JSON.stringify({
			revision: view.revision,
			mode: folderMode ? "folder" : "tree",
			folder: currentFolder,
			expanded: Object.keys(expanded)
		});
		te.Data.bSaveConfig = true;
	};

	const navigateFolder = function (index, clearSearch) {
		if (index == currentFolder && !clearSearch) return;
		history[historyIndex] = { folder: currentFolder, query: searchInput.value, starred: starredOnly };
		if (clearSearch) {
			searchInput.value = "";
			starredOnly = false;
			starFilter.innerText = "☆";
			starFilter.setAttribute("aria-pressed", "false");
		}
		history = history.slice(0, historyIndex + 1);
		history.push({ folder: index, query: searchInput.value, starred: starredOnly });
		historyIndex = history.length - 1;
		currentFolder = index;
		saveView();
		updateHistoryButtons();
		refresh();
	};

	const updateHistoryButtons = function () {
		backButton.disabled = historyIndex == 0;
		forwardButton.disabled = historyIndex >= history.length - 1;
	};

	const updateRowColors = function () {
		const rows = tree.querySelectorAll(".favorites-tree-row");
		let visibleIndex = 0;
		for (let i = 0; i < rows.length; ++i) {
			const row = rows[i];
			row.style.backgroundColor = "";
			if (alternatingRows && row.offsetHeight && row.offsetWidth) {
				if (visibleIndex % 2) row.style.backgroundColor = "rgba(128,128,128,0.12)";
				++visibleIndex;
			}
		}
	};

	const select = function (pick, ev) {
		const index = pick && Number(pick.getAttribute("data-index"));
		if (pick && ev && ev.shiftKey && anchor != null) {
			const order = Array.prototype.filter.call(tree.querySelectorAll("[data-index]"), function (el) {
				return el.offsetWidth && el.offsetHeight;
			});
			const first = order.indexOf(picks[anchor]);
			const last = order.indexOf(pick);
			if (!ev.ctrlKey) selected = {};
			if (first >= 0 && last >= 0) {
				for (let i = Math.min(first, last); i <= Math.max(first, last); ++i) {
					selected[order[i].getAttribute("data-index")] = true;
				}
			} else selected[index] = true;
		} else if (pick && ev && ev.ctrlKey) {
			if (selected[index]) delete selected[index]; else selected[index] = true;
			anchor = index;
		} else {
			selected = {};
			if (pick) selected[index] = true;
			anchor = pick ? index : null;
		}
		for (const key in picks) {
			const active = !!selected[key];
			picks[key].setAttribute("aria-pressed", String(active));
			picks[key].style.backgroundColor = active ? "Highlight" : "transparent";
			picks[key].style.color = active ? "HighlightText" : "";
		}
	};

	const updateDropTargets = function () {
		if (!view || !view.valid || pending) {
			Common.FavoritesTreeMR.Layout = "";
			return;
		}
		const bounds = GetPos(panel);
		const targets = [];
		for (const index in dropTargets) {
			const target = dropTargets[index];
			const el = target.element;
			if (el.offsetWidth && el.offsetHeight) {
				const p = GetPos(el);
				const left = Math.max(p.x, bounds.x);
				const top = Math.max(p.y, bounds.y);
				const right = Math.min(p.x + el.offsetWidth, bounds.x + panel.clientWidth);
				const bottom = el == blank ? bounds.y + panel.clientHeight
					: Math.min(p.y + el.offsetHeight, bounds.y + panel.clientHeight);
				if (left < right && top < bottom) {
					targets.push({
						index: Number(index), parent: target.parent, folder: target.folder,
						left: left, top: top, right: right, bottom: bottom, rowTop: p.y, height: el.offsetHeight
					});
				}
			}
		}
		Common.FavoritesTreeMR.Layout = JSON.stringify({ revision: view.revision, manual: view.sort == "manual", targets: targets });
	};

	const refresh = async function () {
		const request = ++generation;
		const data = JSON.parse(await Sync.FavoritesTreeMR.Snapshot());
		if (startupPending) {
			startupPending = false;
			if (startup == "restore" && savedView.revision == data.revision) {
				currentFolder = Number(savedView.folder);
				if (!isFinite(currentFolder)) currentFolder = -1;
				(savedView.expanded || []).forEach(function (index) { expanded[index] = true; });
			} else if (startup == "expanded" || startup == "restore") {
				data.rows.forEach(function (row) {
					if (String(row.folder) == "true") expanded[row.index] = true;
				});
			}
			history = [{ folder: currentFolder, query: searchInput.value, starred: starredOnly }];
			historyIndex = 0;
			updateHistoryButtons();
		}
		data.sort = sort;
		data.folderMode = folderMode;
		data.currentFolder = currentFolder;
		data.recursiveStars = !!(folderMode && starredOnly && recursiveStars);
		data.globalSearch = !!(folderMode && !starredOnly && searchInput.value);
		data.stars = data.rows.map(function (row) { return String(row.starred); }).join(",");
		if (request != generation || view && view.revision === data.revision && view.sort == data.sort &&
			view.folderMode == data.folderMode && view.currentFolder == data.currentFolder &&
			view.recursiveStars == data.recursiveStars && view.globalSearch == data.globalSearch && view.stars == data.stars) {
			return;
		}
		if (view && view.revision !== data.revision && currentFolder != -1) {
			const prior = view.rows.filter(function (row) { return row.index == currentFolder; })[0];
			const same = data.rows.filter(function (row) {
				return Number(row.index) == currentFolder && String(row.folder) == "true" && prior && row.name == prior.name;
			})[0];
			if (!same) currentFolder = data.currentFolder = -1;
		}
		if (view && view.revision !== data.revision) {
			expanded = {};
			data.rows.forEach(function (row) {
				if (String(row.folder) == "true") expanded[row.index] = true;
			});
			history = [{ folder: currentFolder, query: searchInput.value, starred: starredOnly }];
			historyIndex = 0;
			updateHistoryButtons();
		}
		data.valid = String(data.valid) == "true";
		const branch = document.createElement("div");
		const children = { "-1": branch };
		const siblings = {};
		const controls = {};
		const groups = {};
		const targets = {};
		targets[folderMode ? currentFolder : -1] = { element: blank, parent: -1, folder: true };
		const newPicks = {};
		for (let i = 0; i < data.rows.length; ++i) {
			const row = data.rows[i];
			row.index = Number(row.index);
			row.end = Number(row.end);
			row.parent = Number(row.parent);
			row.folder = String(row.folder) == "true";
			row.starred = String(row.starred) == "true";
			const name = row.name.replace(/\\t.*$/i, "");
			row.title = String(row.literal) == "true" ? name : (await GetText(name)).replace(/&(.)/g, "$1");
			row.title = row.title || label("Unnamed folder", "名前のないフォルダ");
			const entry = document.createElement("div");
			entry.className = "favorites-tree-row";
			entry.style.cssText = "white-space:nowrap; min-height:" + iconSize + "px; line-height:" + iconSize + "px;";
			const group = document.createElement("div");
			groups[row.index] = group;
			group.appendChild(entry);
			entry.style.position = "relative";
			entry.style.paddingRight = "28px";
			if (!siblings[row.parent]) {
				siblings[row.parent] = [];
			}
			siblings[row.parent].push({ row: row, element: group });
			targets[row.index] = { element: entry, parent: row.parent, folder: row.folder };
			let descendants, toggle, icon;
			if (row.folder) {
				descendants = document.createElement("div");
				descendants.style.paddingLeft = "14px";
				children[row.index] = descendants;
				group.appendChild(descendants);
				descendants.style.display = !folderMode && expanded[row.index] ? "" : "none";
				toggle = button(entry, "", function () {
					const expand = descendants.style.display == "none";
					setExpanded(controls[row.index], expand);
					saveView();
					updateRowColors();
					updateDropTargets();
				});
				toggle.style.minWidth = "16px";
				toggle.className = "treebutton";
				toggle.innerHTML = expanded[row.index] ? BUTTONS.opened : BUTTONS.closed;
				if (folderMode) toggle.style.display = "none";
				toggle.title = row.title;
				toggle.setAttribute("aria-expanded", String(!!expanded[row.index]));
				controls[row.index] = { row: row, descendants: descendants, toggle: toggle };
				icon = document.createElement("span");
				icon.style.verticalAlign = "middle";
				icon.innerHTML = folderIcon;
				entry.appendChild(icon);
			} else {
				if (!folderMode) entry.style.paddingLeft = "16px";
				icon = document.createElement("span");
				icon.style.verticalAlign = "middle";
				let image = row.icon;
				try {
					if (!image && /^(?:Open(?: in (?:new tab|background))?|Exec)$/i.test(row.type)) {
						let path = await ExtractPath(te, row.command.split("\n")[0]);
						let item = await api.ILCreateFromPath(path);
						if (await api.ILIsEmpty(item) || await item.Unavailable) {
							const match = /"([^"]*)"/.exec(path);
							if (match) item = await api.ILCreateFromPath(match[1]);
						}
						if (!await api.ILIsEmpty(item) && !await item.Unavailable) {
							image = await GetIconImage(item, CLR_DEFAULT | COLOR_WINDOW);
						}
					}
					icon.innerHTML = await GetImgTag({ src: image || "icon:shell32.dll,0" }, iconSize);
				} catch (e) {
					icon.innerHTML = await GetImgTag({ src: "icon:shell32.dll,0" }, iconSize);
				}
				icon.style.cssText = "position:relative; display:inline-block; vertical-align:middle; width:" + iconSize + "px; height:" + iconSize + "px;";
				const shortcutMark = document.createElement("span");
				shortcutMark.innerText = "↗";
				shortcutMark.style.cssText = "position:absolute; left:-1px; bottom:-1px; font:bold 11px sans-serif; line-height:11px; color:#0754a0; background:white;";
				shortcutMark.setAttribute("aria-hidden", "true");
				icon.appendChild(shortcutMark);
				entry.appendChild(icon);
			}
			const open = async function (newTab) {
				let type = row.type;
				if (/^Open(?: in (?:new tab|background))?$/i.test(type)) {
					try {
						const unavailable = await Sync.FavoritesTreeMR.CheckFolderTargets(row.command);
						if (unavailable) {
							notify(label("This link is unavailable.", "このリンク先は利用できません。") + "\n" + unavailable);
							return;
						}
					} catch (e) {
						notify(label("Could not check this link.", "リンク先を確認できませんでした。") + "\n" + row.command);
						return;
					}
				}
				if (newTab && /^Open(?: in (?:new tab|background))?$/i.test(type)) {
					type = "Open in new tab";
				}
				Exec(te, row.command, type, ui_.hwnd);
			};
			const pick = button(entry, row.title, function (ev) {
				select(pick, ev);
			});
			pick.onmousedown = function (ev) {
				if (ev.button == 0 && selected[row.index]) {
					dragSelection = Object.keys(selected).map(Number);
				} else {
					dragSelection = null;
				}
				if (middleClick && !row.folder && /^Open(?: in (?:new tab|background))?$/i.test(row.type) &&
					(ev.buttons != null ? ev.button == 1 || ev.buttons == 4 : ev.button == 4)) {
					open(true);
					return false;
				}
			};
			pick.setAttribute("data-index", row.index);
			newPicks[row.index] = pick;
			pick.setAttribute("aria-pressed", "false");
			pick.title = row.folder ? row.title : row.command;
			const star = button(entry, row.starred ? "★" : "☆", function (ev) {
				ev.cancelBubble = true;
				edit(data.revision, "star", row.index, -1, row.starred ? "0" : "1");
			});
			star.title = row.starred ? label("Remove star", "星を外す") : label("Add star", "星を付ける");
			star.setAttribute("aria-label", star.title);
			star.setAttribute("aria-pressed", String(row.starred));
			star.style.cssText = "position:sticky; float:right; right:0; font:inherit; font-size:1.2em; border:0; background:transparent; color:" + (row.starred ? "#bd8300" : "inherit") + "; cursor:pointer;";
			star.ondblclick = function (ev) { ev.cancelBubble = true; };
			pick.ondblclick = function (ev) {
				if (row.folder) {
					if (folderMode) {
						navigateFolder(row.index);
					} else {
						renameInline(data, row, pick);
					}
				} else {
					open(newTab || ev && ev.ctrlKey);
				}
			};
			if (middleClick && !row.folder && /^Open(?: in (?:new tab|background))?$/i.test(row.type)) {
				pick.onauxclick = function (ev) {
					if (ev.button == 1) {
						return false;
					}
				};
			}
			pick.draggable = true;
			pick.ondragstart = function (ev) {
				if (!data.valid || pending) {
					return false;
				}
				ev.dataTransfer.effectAllowed = "move";
				if (window.chrome) {
					ev.dataTransfer.setData("text/plain", row.title);
				}
				const indices = dragSelection && dragSelection.indexOf(row.index) >= 0
					? dragSelection : selected[row.index] ? Object.keys(selected).map(Number) : [row.index];
				const selectedRows = data.rows.filter(function (entry) { return indices.indexOf(entry.index) >= 0; });
				Common.FavoritesTreeMR.Drag = JSON.stringify({
					revision: data.revision, index: row.index, end: row.end, parent: row.parent,
					rows: selectedRows
				});
				updateDropTargets();
				return true;
			};
			pick.ondragend = function () {
				dragSelection = null;
				Common.FavoritesTreeMR.Drag = "";
				Addons.FavoritesTreeMR.MarkDropTarget(null);
			};
			icon.onclick = function (ev) { pick.onclick(ev); };
			icon.ondblclick = function (ev) {
				if (row.folder && !folderMode) {
					toggle.onclick(ev);
				} else {
					pick.ondblclick(ev);
				}
			};
			icon.onmousedown = function (ev) { return pick.onmousedown(ev); };
			icon.onauxclick = function (ev) {
				if (pick.onauxclick) return pick.onauxclick(ev);
			};
			icon.draggable = true;
			icon.ondragstart = function (ev) { return pick.ondragstart(ev); };
			icon.ondragend = function () { pick.ondragend(); };
			entry.oncontextmenu = function (ev) {
				ev.cancelBubble = true;
				if (!selected[row.index]) select(pick);
				showMenu(ev, data, row, pick);
				return false;
			};
		}
		if (request != generation) {
			return;
		}
		const compareRows = function (a, b) {
			if (/^folders/.test(data.sort) && a.folder !== b.folder) {
				return a.folder ? -1 : 1;
			}
			const byName = a.title.localeCompare(b.title, ja ? "ja" : "en", { numeric: true });
			return (/-desc$/.test(data.sort) ? -byName : byName) || a.index - b.index;
		};
		for (const parent in siblings) {
			const groups = siblings[parent];
			if (data.sort != "manual") {
				groups.sort(function (a, b) {
					return compareRows(a.row, b.row);
				});
			}
			for (let i = 0; i < groups.length; ++i) {
				children[parent].appendChild(groups[i].element);
			}
		}
		breadcrumb.innerHTML = "";
		breadcrumb.style.display = folderMode ? "" : "none";
		if (folderMode) {
			const chain = [];
			let index = currentFolder;
			while (index != -1) {
				const item = data.rows.filter(function (row) { return row.index == index && row.folder; })[0];
				if (!item) { currentFolder = data.currentFolder = -1; chain.length = 0; break; }
				chain.unshift(item);
				index = item.parent;
			}
			breadcrumb.style.cssText = "padding:4px 3px; border-bottom:1px solid #aaa; font-weight:bold; white-space:nowrap;";
			const icon = document.createElement("span");
			icon.style.verticalAlign = "middle";
			icon.innerHTML = folderIcon;
			breadcrumb.appendChild(icon);
			const name = document.createElement("span");
			name.innerText = " " + (chain.length ? chain[chain.length - 1].title : label("Root", "ルート"));
			breadcrumb.appendChild(name);
		}
		view = data;
		dropTargets = targets;
		folderControls = controls;
		groupsByIndex = groups;
		selected = {};
		anchor = null;
		picks = newPicks;
		tree.innerHTML = "";
		if (data.recursiveStars || data.globalSearch) {
			const current = data.rows.filter(function (row) { return row.index == currentFolder && row.folder; })[0];
			const end = current ? current.end : Infinity;
			const results = document.createElement("div");
			const entries = data.rows.filter(function (row) {
				return data.globalSearch || row.starred && row.index > currentFolder && row.index < end;
			});
			const folders = {};
			for (let i = 0; i < data.rows.length; ++i) {
				if (data.rows[i].folder) folders[data.rows[i].index] = data.rows[i];
			}
			if (data.sort != "manual") {
				entries.sort(compareRows);
			}
			for (let i = 0; i < entries.length; ++i) {
				const row = entries[i];
				const parts = [];
				let parent = row.parent;
				const root = data.globalSearch ? -1 : currentFolder;
				while (parent != root && parent != -1 && folders[parent]) {
					parts.unshift(folders[parent].title);
					parent = folders[parent].parent;
				}
				const group = groups[row.index];
				if ((parts.length || data.globalSearch) && parent == root) {
					const location = document.createElement("button");
					location.type = "button";
					location.innerText = parts.length ? parts.join(" / ") : label("Root", "ルート");
					location.title = label("Open containing folder", "所属フォルダを開く");
					location.style.cssText = "display:block; font:inherit; font-size:0.85em; line-height:1.3; color:GrayText; margin-left:" + (iconSize + 3) + "px; padding:0; border:0; background:transparent; text-align:left; text-decoration:underline; cursor:pointer; white-space:normal; overflow-wrap:anywhere;";
					location.onclick = function (ev) {
						ev.cancelBubble = true;
						navigateFolder(row.parent, true);
					};
					location.ondblclick = function (ev) { ev.cancelBubble = true; };
					location.oncontextmenu = function (ev) { ev.cancelBubble = true; return false; };
					group.firstChild.appendChild(location);
				}
				results.appendChild(group);
			}
			tree.appendChild(results);
		} else {
			tree.appendChild(folderMode ? children[currentFolder] : branch);
		}
		if (folderMode && !data.recursiveStars && !data.globalSearch) {
			tree.firstChild.style.paddingLeft = "0";
			tree.firstChild.style.display = "";
		}
		if (!view.valid) {
			notify(label("The favorites menu structure could not be edited.", "お気に入りメニューの階層を編集できません。"));
		}
		applyFilter();
		saveView();
	};

	const report = function (result) {
		if (result != "ok") {
			const messages = {
				changed: label("Favorites changed. Select the item again.", "お気に入りが更新されました。項目を選び直してください。"),
				noItem: label("Open a folder or select an item first.", "フォルダを開くか、登録する項目を選択してください。"),
				saveError: label("Could not save favorites.", "お気に入りを保存できませんでした。")
			};
			notify(messages[result] || label("This edit is unavailable.", "この編集は実行できません。"));
		}
	};

	const edit = async function (revision, action, source, destination, name) {
		if (pending) {
			return;
		}
		pending = true;
		updateDropTargets();
		try {
			const result = await Sync.FavoritesTreeMR.Edit(revision, action, source, destination, name || "");
			await refresh();
			report(result);
			return result == "ok";
		} catch (e) {
			notify(label("Could not update favorites.", "お気に入りの更新中にエラーが発生しました。"));
		} finally {
			pending = false;
			updateDropTargets();
		}
	};

	const renameInline = function (data, row, pick) {
		if (pending || !data.valid || view !== data || pick.style.display == "none") {
			return;
		}
		const parent = pick.parentNode;
		const input = document.createElement("input");
		input.type = "text";
		input.value = row.title;
		input.setAttribute("aria-label", label("New name", "新しい名前"));
		const nameRect = pick.getBoundingClientRect();
		const panelRect = panel.getBoundingClientRect();
		const available = Math.max(1, panelRect.right - nameRect.left - 2);
		const width = Math.min(nameRect.width + 4, available);
		input.style.cssText = "font:inherit; box-sizing:border-box; width:" + width + "px;";
		let finished = false;
		const finish = function (save, restoreFocus) {
			if (finished) {
				return;
			}
			finished = true;
			const name = input.value.replace(/^\s+|\s+$/g, "");
			parent.removeChild(input);
			pick.style.display = "";
			if (restoreFocus) {
				pick.focus();
			}
			if (save && view === data && name && name != row.title) {
				edit(data.revision, "rename", row.index, -1, name);
			}
		};
		input.onkeydown = function (ev) {
			if (ev.isComposing || ev.keyCode == 229) {
				return;
			}
			if (ev.keyCode == 13 || ev.keyCode == 27) {
				ev.cancelBubble = true;
				finish(ev.keyCode == 13, true);
				return false;
			}
		};
		input.onblur = function () { finish(true, false); };
		input.oncontextmenu = function (ev) { ev.cancelBubble = true; };
		parent.insertBefore(input, pick);
		pick.style.display = "none";
		input.focus();
		input.select();
	};

	const popup = async function (entries, x, y) {
		const menu = await api.CreatePopupMenu();
		try {
			for (let i = 0; i < entries.length; ++i) {
				await api.InsertMenu(menu, MAXINT, MF_BYPOSITION | MF_STRING, i + 1, entries[i].replace(/&/g, "&&"));
			}
			return Number(await api.TrackPopupMenuEx(menu,
				TPM_LEFTALIGN | TPM_LEFTBUTTON | TPM_RIGHTBUTTON | TPM_RETURNCMD, x, y, ui_.hwnd, null, null));
		} finally {
			await api.DestroyMenu(menu);
		}
	};

	const moveItem = async function (data, row, x, y) {
		const names = [];
		const targets = [];
		const paths = { "-1": label("Root", "ルート") };
		const add = function (index) {
			names.push(paths[index]);
			targets.push(index);
		};
		if (row.parent != -1) {
			add(-1);
		}
		for (let i = 0; i < data.rows.length; ++i) {
			const folder = data.rows[i];
			if (folder.folder) {
				paths[folder.index] = paths[folder.parent] + " / " + folder.title;
				if (folder.index != row.parent && (folder.index < row.index || folder.index > row.end)) {
					add(folder.index);
				}
			}
		}
		if (!targets.length) {
			notify(label("No available folders.", "移動できるフォルダがありません。"));
			return;
		}
		const command = await popup(names, x, y);
		if (command > 0 && command <= targets.length) {
			edit(data.revision, "move", row.index, targets[command - 1]);
		}
	};

	const showMenu = async function (ev, data, row, pick) {
		if (pending || !data || !data.valid || view !== data) {
			return;
		}
		const x = ev.screenX * ui_.Zoom;
		const y = ev.screenY * ui_.Zoom;
		const destination = row ? (row.folder ? row.index : row.parent) : folderMode ? currentFolder : -1;
		const entries = [
			label("New folder", "新規フォルダ"),
			label("Add favorite", "お気に入り追加")
		];
		if (row) {
			entries.push(label("Rename", "名前変更"), label("Move to…", "移動先を選択…"), label("Remove", "削除"));
			if (!row.folder) {
				entries.push(label("Information", "情報"));
			}
		}
		const command = await popup(entries, x, y);
		if (view !== data) {
			return;
		}
		switch (command) {
			case 1:
				InputDialog(label("Folder name", "フォルダ名"), "", function (name) {
					if (name && /\S/.test(name)) {
						edit(data.revision, "folder", -1, destination, name);
					}
				});
				break;
			case 2:
				edit(data.revision, "add", -1, destination);
				break;
			case 3:
				renameInline(data, row, pick);
				break;
			case 4:
				await moveItem(data, row, x, y);
				break;
			case 5: {
				const message = row.folder
					? label("Remove this folder and all favorites inside?", "このフォルダと中のお気に入りをすべて削除しますか？")
					: label("Remove this favorite?", "このお気に入りを削除しますか？");
				if (await confirmOk(message + "\n" + row.title)) {
					edit(data.revision, "remove", row.index, -1);
				}
				break;
			}
			case 6:
				await Sync.FavoritesTreeMR.OpenInfo(data.revision, row.index, row.title, row.type, row.command);
				break;
		}
	};

	panel.oncontextmenu = function (ev) {
		showMenu(ev, view);
		return false;
	};
	panel.ondblclick = function (ev) {
		if (ev.target != blank && ev.target != panel && ev.target != tree &&
			ev.target != tree.firstChild) return;
		if (folderMode && currentFolder != -1 && view) {
			const row = view.rows.filter(function (item) { return item.index == currentFolder; })[0];
			navigateFolder(row ? row.parent : -1);
		}
	};
	const sortCaption = function () {
		return sortLabels[modes.indexOf(sort)] + " ▾";
	};
	const setExpanded = function (control, isExpanded) {
		control.descendants.style.display = isExpanded ? "" : "none";
		control.toggle.innerHTML = isExpanded ? BUTTONS.opened : BUTTONS.closed;
		control.toggle.setAttribute("aria-expanded", String(isExpanded));
		if (isExpanded) {
			expanded[control.row.index] = true;
		} else {
			delete expanded[control.row.index];
		}
	};
	const collapseButton = button(sortBar, "▲", function () {
		const indices = Object.keys(selected).map(Number);
		const roots = [];
		for (let i = 0; i < indices.length; ++i) {
			const row = view.rows.filter(function (item) { return item.index == indices[i]; })[0];
			if (row) {
				const index = row.folder ? row.index : row.parent;
				if (index == -1) {
					roots.length = 0;
					break;
				}
				const control = folderControls[index];
				if (control) roots.push(control.row);
			}
		}
		for (const index in folderControls) {
			const control = folderControls[index];
			if (!roots.length) {
				setExpanded(control, false);
			} else if (roots.some(function (row) { return control.row.index == row.index; })) {
				setExpanded(control, true);
			} else if (roots.some(function (row) {
				return control.row.index > row.index && control.row.index < row.end;
			})) {
				setExpanded(control, false);
			}
		}
		updateRowColors();
		updateDropTargets();
		saveView();
	});
	collapseButton.title = label("Collapse selected folders", "選択した階層をすべて閉じる");
	collapseButton.setAttribute("aria-label", collapseButton.title);
	if (doubleCollapse) {
		collapseButton.title += label(" (double-click to collapse all)", "（ダブルクリックで全て閉じる）");
		collapseButton.ondblclick = function () {
			for (const index in folderControls) setExpanded(folderControls[index], false);
			updateRowColors();
			updateDropTargets();
			saveView();
		};
	}
	const expandButton = button(sortBar, "▼", function () {
		for (const index in folderControls) setExpanded(folderControls[index], true);
		updateRowColors();
		updateDropTargets();
		saveView();
	});
	expandButton.title = label("Expand all folders", "すべて展開");
	expandButton.setAttribute("aria-label", expandButton.title);
	collapseButton.style.cssText = expandButton.style.cssText = toolbarButtonStyle;
	const restoreHistory = function (index) {
		history[historyIndex] = { folder: currentFolder, query: searchInput.value, starred: starredOnly };
		historyIndex = index;
		const state = history[historyIndex];
		currentFolder = state.folder;
		searchInput.value = state.query;
		starredOnly = state.starred;
		starFilter.innerText = starredOnly ? "★" : "☆";
		starFilter.setAttribute("aria-pressed", String(starredOnly));
		saveView();
		updateHistoryButtons();
		refresh().then(applyFilter);
	};
	const backButton = button(sortBar, "◀", function () {
		if (historyIndex > 0) {
			restoreHistory(historyIndex - 1);
		}
	});
	const forwardButton = button(sortBar, "▶", function () {
		if (historyIndex < history.length - 1) {
			restoreHistory(historyIndex + 1);
		}
	});
	backButton.title = label("Back", "戻る");
	forwardButton.title = label("Forward", "進む");
	backButton.setAttribute("aria-label", backButton.title);
	forwardButton.setAttribute("aria-label", forwardButton.title);
	backButton.style.cssText = forwardButton.style.cssText = toolbarButtonStyle;
	backButton.style.display = forwardButton.style.display = "none";
	updateHistoryButtons();
	const sortButton = button(sortBar, sortCaption(), async function (ev) {
		const command = await popup(sortLabels, ev.screenX * ui_.Zoom, ev.screenY * ui_.Zoom);
		if (command > 0 && command <= modes.length) {
			sort = modes[command - 1];
			te.Data.Conf_FavoritesTreeMRSort = sort;
			te.Data.bSaveConfig = true;
			sortButton.innerText = sortCaption();
			await refresh();
		}
	});
	const editButton = button(sortBar, label("Edit links", "リンク修正"), async function () {
		const indices = Object.keys(selected).map(Number);
		if (!view || !view.valid || !indices.length) {
			notify(label("Select favorites or folders first.", "ショートカットまたはフォルダを選択してください。"));
			return;
		}
		const result = await Sync.FavoritesTreeMR.OpenBulk(view.revision, JSON.stringify(indices));
		if (result != "ok") report(result);
	});
	searchInput.oninput = function () {
		if (folderMode && !starredOnly && view && view.globalSearch != !!searchInput.value) {
			refresh();
		} else {
			applyFilter();
		}
	};
	const starFilter = button(searchBar, "☆", function () {
		starredOnly = !starredOnly;
		starFilter.innerText = starredOnly ? "★" : "☆";
		starFilter.setAttribute("aria-pressed", String(starredOnly));
		if (folderMode) refresh(); else applyFilter();
	});
	starFilter.title = label("Show starred only", "星付きのみ表示");
	starFilter.setAttribute("aria-label", starFilter.title);
	starFilter.setAttribute("aria-pressed", "false");
	starFilter.style.cssText = toolbarButtonStyle;
	sortButton.style.cssText = toolbarButtonStyle;
	editButton.style.cssText = toolbarButtonStyle;
	const modeButton = button(sortBar, label("Tree", "ツリー"), function () {
		folderMode = !folderMode;
		currentFolder = -1;
		history = [{ folder: -1, query: searchInput.value, starred: starredOnly }];
		historyIndex = 0;
		updateHistoryButtons();
		updateModeButtons();
		saveView();
		refresh();
	});
	modeButton.style.cssText = toolbarButtonStyle;
	const updateModeButtons = function () {
		collapseButton.style.display = expandButton.style.display = folderMode ? "none" : "";
		backButton.style.display = forwardButton.style.display = folderMode ? "" : "none";
		modeButton.innerText = folderMode ? label("Folder", "フォルダ") : label("Tree", "ツリー");
	};
	updateModeButtons();
	panel.appendChild(sortBar);
	panel.appendChild(searchBar);
	panel.appendChild(breadcrumb);
	panel.appendChild(tree);
	panel.appendChild(blank);
	Common.FavoritesTreeMR = await api.CreateObject("Object");
	panel.onscroll = updateDropTargets;
	Addons.FavoritesTreeMR = {
		UpdateDropTargets: updateDropTargets,
		MarkDropTarget: function (index, edge) {
			const target = index == null ? null : dropTargets[index];
			const el = target && target.element;
			if (el != marked || edge != markedEdge) {
				if (marked) {
					marked.style.outline = "";
					marked.style.boxShadow = "";
				}
				if (el) {
					if (edge) {
						el.style.boxShadow = "inset 0 " + (edge == "before" ? "2px" : "-2px") + " 0 Highlight";
					} else {
						el.style.outline = "1px solid Highlight";
					}
				}
				marked = el;
				markedEdge = edge;
			}
		},
		ReportDrop: async function (result) {
			await refresh();
			report(result);
		}
	};
	await $.importScript("addons\\" + Addon_Id + "\\sync.js");
	AddEvent("Layout", async function () {
		await SetAddon(Addon_Id, "LeftBar2", panel);
		await refresh();
	});
	AddEvent("FavoriteChanged", refresh);
	AddEvent("Load", function () {
		setTimeout(function () {
			updateRowColors();
			updateDropTargets();
		}, 0);
	});
	AddEvent("Resize", function () {
		updateRowColors();
		updateDropTargets();
	});
} else {
	SetTabContents(0, "", [
		'<label><input type="checkbox" id="NewTab" value="1">',
		label("Open folder shortcuts in a new tab on double-click", "ダブルクリックでフォルダへのショートカットを新しいタブで開く"),
		'</label><br><label><input type="checkbox" id="DisableMiddleClick" value="1">',
		label("Disable opening in a new tab on middle-click", "中クリックで新しいタブを開く動作を無効にする"),
		'</label><br><label><input type="checkbox" id="DoubleCollapse" value="1">',
		label("Double-click the collapse button to close all folders", "閉じるボタンのダブルクリックですべてのフォルダを閉じる"),
		'</label><br><label>',
		label("Icon size (12–64 px)", "アイコンサイズ（12～64 px）"),
		' <input type="number" id="FavoritesTreeMRIconSize" min="12" max="64" placeholder="20" style="width:5em"></label>',
		'<br><label><input type="checkbox" id="AlternatingRows" value="1">',
		label("Alternate row colors", "行を交互に色分けする"),
		'</label><br><label><input type="checkbox" id="RecursiveStars" value="1">',
		label("Include subfolders when showing starred items in folder view", "フォルダ表示で星付き項目を表示するとき、子フォルダ内も対象にする"),
		'</label><br><label>',
		label("On startup", "起動時の表示"),
		' <select id="StartupView">',
		'<option value="expanded">', label("Tree, expanded", "ツリー（すべて展開）"), '</option>',
		'<option value="collapsed">', label("Tree, collapsed", "ツリー（すべて閉じる）"), '</option>',
		'<option value="folder">', label("Folder view", "フォルダ表示（ルート）"), '</option>',
		'<option value="restore">', label("Restore previous view", "前回の表示を復元"), '</option>',
		'</select></label>',
		'<br><br><button type="button" onclick="FavoritesTreeMRTransfer(false)">',
		label("Export favorites", "お気に入りを書き出す"), '</button> ',
		'<button type="button" onclick="FavoritesTreeMRTransfer(true)">',
		label("Import favorites", "お気に入りを読み込む"), '</button>'
	]);
	window.FavoritesTreeMRTransfer = async function (importing) {
		try {
			const sync = await MainWindow.Sync.FavoritesTreeMR;
			const result = importing ? await sync.ImportConfig() : await sync.ExportConfig();
			if (result == "cancel") return;
			const message = result == "ok"
				? importing ? label("Favorites imported.", "お気に入りを読み込みました。") : label("Favorites exported.", "お気に入りを書き出しました。")
				: result == "invalid" ? label("The file or favorites data is invalid.", "ファイルまたはお気に入りの内容が正しくありません。")
				: label("Could not save the data.", "データを保存できませんでした。");
			await MessageBox(message, label("Favorites tree", "お気に入りツリー"), MB_OK);
		} catch (e) {
			await MessageBox(label("The operation failed.", "操作に失敗しました。"), label("Favorites tree", "お気に入りツリー"), MB_OK);
		}
	};
}
