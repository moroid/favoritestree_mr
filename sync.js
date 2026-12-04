// Based on Favorites Bar by Gaku (MIT).
Sync.FavoritesTreeMR = {
	Read: function (favorites) {
		const items = favorites.getElementsByTagName("Item");
		const rows = [];
		const parents = [];
		let valid = true;
		for (let i = 0; i < items.length; ++i) {
			const item = items[i];
			const type = item.getAttribute("Type") || "";
			const name = item.getAttribute("Name") || "";
			const command = item.text || "";
			const flag = SameText(type, "Menus") ? command.toLowerCase() : "";
			if (flag == "close") {
				const folder = parents.pop();
				if (folder) {
					folder.end = i;
				} else {
					valid = false;
				}
				continue;
			}
			if (flag != "open" && (flag || !name || name == "-" || name == "/" || name == "//")) {
				continue;
			}
			const row = {
				index: i,
				end: i,
				parent: parents.length ? parents[parents.length - 1].index : -1,
				folder: flag == "open",
				name: name,
				literal: !!item.getAttribute("Org"),
				type: type,
				icon: item.getAttribute("Icon") || "",
				starred: item.getAttribute("FavoriteStar") == "1",
				command: command
			};
			rows.push(row);
			if (row.folder) {
				parents.push(row);
			}
		}
		return { revision: favorites.xml, rows: rows, valid: valid && !parents.length };
	},

	Snapshot: function () {
		const favorites = te.Data.xmlMenus.getElementsByTagName("Favorites")[0];
		if (!favorites) return JSON.stringify({ rows: [], valid: false });
		const model = Sync.FavoritesTreeMR.Read(favorites);
		if (model.valid) Sync.FavoritesTreeMR.ReconcileStars(model);
		return JSON.stringify(model);
	},

	ReconcileStars: function (model) {
		const path = BuildPath(te.Data.DataFolder, "config\\favoritestree_mr-stars.json");
		let saved;
		try {
			saved = JSON.parse(ReadTextFile(path));
			if (!saved || !Array.isArray(saved.rows)) saved = null;
		} catch (e) {
			saved = null;
		}
		if (saved && saved.revision == model.revision) {
			for (let i = 0; i < model.rows.length; ++i) {
				model.rows[i].starred = !!(saved.rows[i] && saved.rows[i].starred);
			}
			return true;
		}
		if (saved) {
			const old = saved.rows;
			const used = {};
			for (let i = 0; i < model.rows.length; ++i) model.rows[i].starred = false;
			const passes = [
				function (a, b) { return a.folder == b.folder && a.type == b.type && a.name == b.name && a.command == b.command; },
				function (a, b) { return !a.folder && !b.folder && a.type == b.type && a.command == b.command; },
				function (a, b) { return a.folder == b.folder && a.type == b.type && a.name == b.name; }
			];
			const matched = {};
			for (let p = 0; p < passes.length; ++p) {
				for (let i = 0; i < model.rows.length; ++i) {
					if (matched[i]) continue;
					const candidates = [];
					for (let j = 0; j < old.length; ++j) {
						if (!used[j] && passes[p](model.rows[i], old[j])) candidates.push(j);
					}
					if (candidates.length != 1) continue;
					let count = 0;
					for (let j = 0; j < model.rows.length; ++j) {
						if (!matched[j] && passes[p](model.rows[j], old[candidates[0]])) ++count;
					}
					if (count == 1) {
						model.rows[i].starred = !!old[candidates[0]].starred;
						matched[i] = true;
						used[candidates[0]] = true;
					}
				}
			}
		}
		return Sync.FavoritesTreeMR.SaveStars(model);
	},

	SaveStars: function (model) {
		const path = BuildPath(te.Data.DataFolder, "config\\favoritestree_mr-stars.json");
		const contents = JSON.stringify({ revision: model.revision, rows: model.rows });
		try {
			if (WriteTextFile(path + ".tmp", contents)) return false;
			if (api.PathFileExists(path)) SafeReplaceFile(path);
			else if (!api.MoveFileEx(path + ".tmp", path, MOVEFILE_WRITE_THROUGH)) return false;
			return !api.PathFileExists(path + ".tmp");
		} catch (e) {
			return false;
		}
	},

	ExportConfig: function () {
		const favorites = te.Data.xmlMenus.getElementsByTagName("Favorites")[0];
		if (!favorites) return "invalid";
		const model = Sync.FavoritesTreeMR.Read(favorites);
		if (!model.valid || !Sync.FavoritesTreeMR.ReconcileStars(model)) return "saveError";
		const dialog = api.CreateObject("CommonDialog");
		dialog.Filter = MakeCommDlgFilter("JSON (*.json)\t|*.json");
		dialog.DefExt = "json";
		dialog.FileName = "favoritestree_mr.json";
		dialog.Flags = OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST;
		if (!dialog.ShowSave()) return "cancel";
		const data = { format: "TablacusFavoritesTree", version: 1, favorites: favorites.xml, stars: [] };
		for (let i = 0; i < model.rows.length; ++i) {
			if (model.rows[i].starred) data.stars.push(model.rows[i].index);
		}
		const path = dialog.FileName;
		if (WriteTextFile(path, JSON.stringify(data))) return "saveError";
		return "ok";
	},

	ImportConfig: function () {
		const dialog = api.CreateObject("CommonDialog");
		dialog.Filter = MakeCommDlgFilter("JSON (*.json)\t|*.json");
		dialog.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST;
		if (!dialog.ShowOpen()) return "cancel";
		let data, source;
		try {
			data = JSON.parse(ReadTextFile(dialog.FileName));
			if (!data || data.format != "TablacusFavoritesTree" || data.version != 1 ||
				typeof data.favorites != "string" || !Array.isArray(data.stars)) return "invalid";
			source = api.CreateObject("Msxml2.DOMDocument");
			source.async = false;
			source.resolveExternals = false;
			source.setProperty("ProhibitDTD", true);
			if (!source.loadXML(data.favorites) || !source.documentElement ||
				source.documentElement.nodeName != "Favorites") return "invalid";
		} catch (e) {
			return "invalid";
		}
		const xml = te.Data.xmlMenus;
		const live = xml.getElementsByTagName("Favorites")[0];
		if (!live) return "invalid";
		const imported = xml.createElement("Favorites");
		const attrs = source.documentElement.attributes;
		for (let i = 0; i < attrs.length; ++i) imported.setAttribute(attrs[i].name, attrs[i].value);
		const children = source.documentElement.childNodes;
		for (let i = 0; i < children.length; ++i) {
			const node = children[i];
			if (node.nodeType == 3 && !/\S/.test(node.text)) continue;
			if (node.nodeType != 1 || node.nodeName != "Item" ||
				node.getElementsByTagName("*").length) return "invalid";
			const item = xml.createElement("Item");
			for (let j = 0; j < node.attributes.length; ++j) {
				const attr = node.attributes[j];
				item.setAttribute(attr.name, attr.value);
			}
			item.text = node.text;
			imported.appendChild(item);
		}
		const model = Sync.FavoritesTreeMR.Read(imported);
		if (!model.valid) return "invalid";
		const stars = {};
		for (let i = 0; i < data.stars.length; ++i) {
			const index = data.stars[i];
			if (typeof index != "number" || index < 0 || index % 1) return "invalid";
			stars[index] = true;
		}
		for (let i = 0; i < model.rows.length; ++i) {
			model.rows[i].starred = !!stars[model.rows[i].index];
			delete stars[model.rows[i].index];
		}
		if (Object.keys(stars).length) return "invalid";
		if (!confirmOk("現在のお気に入りを読み込んだ内容に置き換えます。よろしいですか？")) return "cancel";
		const previous = Sync.FavoritesTreeMR.Read(live);
		if (!Sync.FavoritesTreeMR.ReconcileStars(previous)) return "saveError";
		const parent = live.parentNode;
		parent.replaceChild(imported, live);
		const path = BuildPath(te.Data.DataFolder, "config\\menus.xml");
		try {
			xml.save(path + ".tmp");
			if (!Sync.FavoritesTreeMR.SaveStars(model)) throw new Error("stars");
			if (api.PathFileExists(path)) SafeReplaceFile(path);
			else if (!api.MoveFileEx(path + ".tmp", path, MOVEFILE_WRITE_THROUGH)) throw new Error("menus");
			if (api.PathFileExists(path + ".tmp")) throw new Error("menus");
		} catch (e) {
			parent.replaceChild(live, imported);
			Sync.FavoritesTreeMR.SaveStars(previous);
			return "saveError";
		}
		FavoriteChanged();
		return "ok";
	},

	CheckFolderTargets: function (command) {
		const lines = command.split(/\r?\n/);
		for (let i = 0; i < lines.length; ++i) {
			if (!lines[i]) continue;
			const path = ExtractPath(te, lines[i]);
			const item = api.ILCreateFromPath(path);
			if (!item || api.ILIsEmpty(item) || item.Unavailable ||
				(/^(?:[a-z]:[\\/]|\\\\)/i.test(path) && !api.PathFileExists(path))) {
				return lines[i];
			}
		}
		return "";
	},

	ShowProperties: function (type, command) {
		if (!/^(?:Open(?: in (?:new tab|background))?|Exec)$/i.test(type)) {
			return false;
		}
		const line = command.split(/\r?\n/)[0];
		const path = ExtractPath(te, line);
		let item = api.ILCreateFromPath(path);
		if ((api.ILIsEmpty(item) || item.Unavailable) && SameText(type, "Exec")) {
			const args = api.CommandLineToArgv(ExtractMacro(te, line));
			item = args && args[0] ? api.ILCreateFromPath(args[0]) : null;
		}
		if (!item || api.ILIsEmpty(item) || item.Unavailable) {
			return false;
		}
		return InvokeCommand(item, 0, te.hwnd, "properties", null, null, SW_SHOWNORMAL, 0, 0, null, CMF_DEFAULTONLY) == S_OK;
	},

	OpenInfo: function (revision, index, title, type, command) {
		const opt = api.CreateObject("Object");
		opt.Title = title;
		opt.Command = command;
		opt.HasProperties = /^(?:Open(?: in (?:new tab|background))?|Exec)$/i.test(type);
		opt.Modal = false;
		opt.Properties = function (value) {
			return Sync.FavoritesTreeMR.ShowProperties(type, value);
		};
		opt.Save = function (value) {
			return Sync.FavoritesTreeMR.Edit(revision, "retarget", index, -1, value);
		};
		opt.MainWindow = MainWindow;
		opt.width = 500;
		opt.height = 220;
		ShowDialog(BuildPath(te.Data.Installed, "addons\\favoritestree_mr\\info.html"), opt);
	},

	OpenBulk: function (revision, selection) {
		const live = te.Data.xmlMenus.getElementsByTagName("Favorites")[0];
		if (!live || live.xml != revision) return "changed";
		const model = Sync.FavoritesTreeMR.Read(live);
		if (!model.valid) return "invalid";
		const indices = JSON.parse(selection);
		const chosen = {};
		for (let i = 0; i < indices.length; ++i) chosen[indices[i]] = true;
		const rows = [];
		for (let i = 0; i < model.rows.length; ++i) {
			const row = model.rows[i];
			if (row.folder || !/^(?:Open(?: in (?:new tab|background))?|Exec)$/i.test(row.type)) continue;
			let include = !!chosen[row.index];
			for (let j = 0; j < model.rows.length && !include; ++j) {
				const folder = model.rows[j];
				include = folder.folder && chosen[folder.index] && row.index > folder.index && row.index < folder.end;
			}
			if (include) rows.push({ index: row.index, name: row.name, type: row.type, command: row.command });
		}
		if (!rows.length) return "noItem";
		const opt = api.CreateObject("Object");
		opt.Rows = JSON.stringify(rows);
		opt.Save = function (changes) {
			return Sync.FavoritesTreeMR.Edit(revision, "batch", -1, -1, changes);
		};
		opt.Modal = false;
		opt.MainWindow = MainWindow;
		opt.width = 850;
		opt.height = 600;
		ShowDialog(BuildPath(te.Data.Installed, "addons\\favoritestree_mr\\bulk.html"), opt);
		return "ok";
	},

	Edit: function (revision, action, source, destination, name, dropped) {
		const xml = te.Data.xmlMenus;
		const live = xml.getElementsByTagName("Favorites")[0];
		if (!live || live.xml != revision) {
			return "changed";
		}
		const model = Sync.FavoritesTreeMR.Read(live);
		if (!model.valid) {
			return "invalid";
		}
		if (!Sync.FavoritesTreeMR.ReconcileStars(model)) return "saveError";
		if (action == "star") {
			for (let i = 0; i < model.rows.length; ++i) {
				if (model.rows[i].index == source) {
					model.rows[i].starred = name == "1";
					if (!Sync.FavoritesTreeMR.SaveStars(model)) return "saveError";
					FavoriteChanged();
					return "ok";
				}
			}
			return "invalid";
		}
		const favorites = live.cloneNode(true);
		const items = favorites.getElementsByTagName("Item");
		let row, target;
		for (let i = 0; i < model.rows.length; ++i) {
			const entry = model.rows[i];
			if (entry.index == source) {
				row = entry;
			}
			if (entry.index == destination && (entry.folder || action == "reorder")) {
				target = entry;
			}
		}
		if (destination != -1 && !target) {
			return "invalid";
		}
		if (action == "reorder" && (!row || !target || row.index == target.index ||
			row.parent != target.parent || (name != "before" && name != "after"))) {
			return "invalid";
		}
		// A group's closing marker is the insertion point for its last child.
		const insertionIndex = action == "reorder" ? (name == "before" ? target.index : target.end + 1)
			: target ? target.end : items.length;
		const before = insertionIndex < items.length ? items[insertionIndex] : null;
		if (action == "reorder" && name == "after" && target.end + 1 == row.index) {
			return "ok";
		}
		const insert = function (item) {
			if (before) {
				favorites.insertBefore(item, before);
			} else {
				favorites.appendChild(item);
			}
		};
		const create = function (label, type, command) {
			const item = xml.createElement("Item");
			item.setAttribute("Name", label);
			item.setAttribute("Filter", "");
			item.setAttribute("Type", type);
			item.setAttribute("Org", "1");
			item.text = command;
			insert(item);
		};
		const addFavorite = function (item) {
			if (item && item.Path) {
				const path = item.Path;
				const file = !item.Enum && api.PathFileExists(path) && !api.PathIsDirectory(path);
				create(GetFolderItemName(item), file ? "Exec" : "Open", file ? PathQuoteSpaces(path) : path);
				return true;
			}
		};
		if (action == "multimove") {
			const indices = JSON.parse(name);
			const chosen = {};
			for (let i = 0; i < indices.length; ++i) chosen[indices[i]] = true;
			const blocks = [];
			for (let i = 0; i < model.rows.length; ++i) {
				const entry = model.rows[i];
				if (!chosen[entry.index]) continue;
				if (blocks.length && entry.index <= blocks[blocks.length - 1].end) continue;
				blocks.push(entry);
				delete chosen[entry.index];
			}
			if (!blocks.length || blocks.some(function (entry) {
				return target && target.index >= entry.index && target.index <= entry.end;
			})) return "invalid";
			const moving = [];
			for (let i = 0; i < blocks.length; ++i) {
				for (let j = blocks[i].index; j <= blocks[i].end; ++j) moving.push(items[j]);
			}
			for (let i = 0; i < moving.length; ++i) {
				favorites.removeChild(moving[i]);
				insert(moving[i]);
			}
		} else if (action == "batch") {
			const changes = JSON.parse(name);
			const allowed = {};
			for (let i = 0; i < model.rows.length; ++i) {
				const entry = model.rows[i];
				if (!entry.folder && /^(?:Open(?: in (?:new tab|background))?|Exec)$/i.test(entry.type)) allowed[entry.index] = entry;
			}
			if (!changes.length) return "invalid";
			for (let i = 0; i < changes.length; ++i) {
				const change = changes[i];
				if (!allowed[change.index] || allowed[change.index].command != change.before ||
					typeof change.after != "string" || !change.after.trim()) return "invalid";
				items[change.index].text = change.after;
				delete allowed[change.index];
			}
		} else {
		name = name && name.replace(/^\s+|\s+$/g, "");
		if (action == "folder" && name) {
			create(name, "Menus", "Open");
			create("", "Menus", "Close");
		} else if (action == "add") {
			const fv = te.Ctrl(CTRL_FV);
			const selected = fv && fv.SelectedItems();
			const item = selected && selected.Count ? selected.Item(0) : fv && fv.FolderItem;
			if (!addFavorite(item)) {
				return "noItem";
			}
		} else if (action == "drop") {
			let added = false;
			for (let i = 0; i < dropped.Count; ++i) {
				if (addFavorite(dropped.Item(i))) {
					added = true;
				}
			}
			if (!added) {
				return "noItem";
			}
		} else if (action == "rename" && row && name) {
			items[row.index].setAttribute("Name", name);
			items[row.index].setAttribute("Org", "1");
		} else if (action == "retarget" && row && !row.folder && name) {
			let type = row.type;
			let command = name;
			if (/^(?:Open(?: in (?:new tab|background))?|Exec)$/i.test(type) && !/[\r\n]/.test(name)) {
				const path = ExtractPath(te, name);
				if (api.PathIsDirectory(path)) {
					type = SameText(type, "Exec") ? "Open" : type;
				} else if (api.PathFileExists(path)) {
					type = "Exec";
					command = PathQuoteSpaces(PathUnquoteSpaces(name));
				}
			}
			items[row.index].setAttribute("Type", type);
			items[row.index].text = command;
		} else if (row && (action == "remove" || action == "move" || action == "reorder")) {
			if (action == "move" && (destination == row.parent ||
				target && target.index >= row.index && target.index <= row.end)) {
				return "invalid";
			}
			const block = [];
			for (let i = row.index; i <= row.end; ++i) {
				block.push(items[i]);
			}
			for (let i = 0; i < block.length; ++i) {
				favorites.removeChild(block[i]);
				if (action != "remove") {
					insert(block[i]);
				}
			}
		} else {
			return "invalid";
		}
		}

		const parent = live.parentNode;
		parent.replaceChild(favorites, live);
		const path = BuildPath(te.Data.DataFolder, "config\\menus.xml");
		try {
			xml.save(path + ".tmp");
			if (api.PathFileExists(path)) {
				SafeReplaceFile(path);
			} else if (!api.MoveFileEx(path + ".tmp", path, MOVEFILE_WRITE_THROUGH)) {
				throw new Error("Unable to save menus.xml");
			}
			if (api.PathFileExists(path + ".tmp")) {
				throw new Error("Unable to replace menus.xml");
			}
		} catch (e) {
			parent.replaceChild(live, favorites);
			return "saveError";
		}
		FavoriteChanged();
		return "ok";
	},

	DropTarget: function (ctrl, data, point) {
		if (ctrl.Type != CTRL_WB || !Common.FavoritesTreeMR.Layout) {
			return;
		}
		const layout = JSON.parse(Common.FavoritesTreeMR.Layout);
		const drag = Common.FavoritesTreeMR.Drag;
		const source = drag ? JSON.parse(drag) : null;
		const pt = point.Clone();
		api.ScreenToClient(WebBrowser.hwnd, pt);
		for (let i = 0; i < layout.targets.length; ++i) {
			const target = layout.targets[i];
			if (PtInRect(target, pt)) {
				let edge = "";
				const sourceRows = source && source.rows || (source ? [source] : []);
				if (source && sourceRows.length == 1 && layout.manual && target.index >= 0 && target.parent == source.parent && target.index != source.index) {
					const fraction = (pt.y - target.rowTop) / target.height;
					edge = fraction < 0.25 ? "before" : fraction >= 0.75 ? "after" : "";
				}
				const blocked = source ? source.revision != layout.revision || !edge &&
					(!target.folder || sourceRows.some(function (entry) {
						return target.index >= entry.index && target.index <= entry.end;
					}) || sourceRows.every(function (entry) { return target.index == entry.parent; }))
					: !target.folder || !data.Count;
				return { index: target.index, revision: layout.revision, source: source, blocked: blocked, edge: edge };
			}
		}
	}
};

AddEvent("DragEnter", function (ctrl) {
	if (ctrl.Type == CTRL_WB) {
		InvokeUI("Addons.FavoritesTreeMR.UpdateDropTargets");
		return S_OK;
	}
});

AddEvent("DragOver", function (ctrl, data, keys, point, effect) {
	if (ctrl.Type != CTRL_WB) {
		return;
	}
	const target = Sync.FavoritesTreeMR.DropTarget(ctrl, data, point);
	InvokeUI("Addons.FavoritesTreeMR.MarkDropTarget", [target && !target.blocked ? target.index : null, target ? target.edge : ""]);
	if (target) {
		effect[0] = target.blocked ? DROPEFFECT_NONE : target.source ? DROPEFFECT_MOVE : DROPEFFECT_LINK;
		return S_OK;
	}
}, true);

AddEvent("Drop", function (ctrl, data, keys, point, effect) {
	if (ctrl.Type != CTRL_WB) {
		return;
	}
	const target = Sync.FavoritesTreeMR.DropTarget(ctrl, data, point);
	InvokeUI("Addons.FavoritesTreeMR.MarkDropTarget", [null]);
	if (target) {
		if (target.source) {
			Common.FavoritesTreeMR.Drag = "";
		}
		effect[0] = DROPEFFECT_NONE;
		if (!target.blocked) {
			const result = target.source
				? target.source.rows && target.source.rows.length > 1
					? Sync.FavoritesTreeMR.Edit(target.revision, "multimove", -1, target.index, JSON.stringify(target.source.rows.map(function (row) { return row.index; })))
					: Sync.FavoritesTreeMR.Edit(target.revision, target.edge ? "reorder" : "move", target.source.index, target.index, target.edge)
				: Sync.FavoritesTreeMR.Edit(target.revision, "drop", -1, target.index, "", data);
			if (result == "ok") {
				effect[0] = target.source ? DROPEFFECT_MOVE : DROPEFFECT_LINK;
			}
			InvokeUI("Addons.FavoritesTreeMR.ReportDrop", [result]);
		}
		return S_OK;
	}
}, true);

AddEvent("DragLeave", function (ctrl) {
	if (ctrl.Type == CTRL_WB) {
		InvokeUI("Addons.FavoritesTreeMR.MarkDropTarget", [null]);
	}
});
