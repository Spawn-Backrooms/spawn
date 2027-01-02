-- Tests for the lantern's checkpoints: eight small ones, then 500 random journeys.
local Checkpoint = import("Checkpoint.luau")
local LANTERNS = 8

-- A small game world: its own clock, and a store that is slow and sometimes fails.
local function newWorld(seed, failing)
	local rng, now, queue, n = Random and Random.new(seed) or nil, 0, {}, 0
	math.randomseed(seed)
	local world = { data = {}, lit = {}, trace = {} }
	local function resume(co, ...)
		local ok, err = coroutine.resume(co, ...)
		if not ok then error(err, 0) end
	end
	function world.at(t, fn) n += 1; table.insert(queue, { t = now + t, n = n, fn = fn }) end
	function world.delay(t, fn) world.at(t, function() resume(coroutine.create(fn)) end) end
	function world.note(kind, id, lantern) table.insert(world.trace, { now, kind, id, lantern or 0 }) end
	function world.wait(t)
		local stop = now + t
		while true do
			table.sort(queue, function(a, b) return if a.t == b.t then a.n < b.n else a.t < b.t end)
			if not queue[1] or queue[1].t > stop then break end
			local job = table.remove(queue, 1); now = job.t; job.fn()
		end
		now = stop
	end
	function world.light(id, lantern) world.lit[id] = world.lit[id] or {}; world.lit[id][lantern] = (world.lit[id][lantern] or 0) + 1; world.note("light", id, lantern) end
	local misses = {}
	local function trip(id)
		local co = coroutine.running(); world.at(0.1 + math.random() * 0.9, function() resume(co) end); coroutine.yield()
		if failing and (misses[id] or 0) < 3 and math.random() < 0.3 then misses[id] = (misses[id] or 0) + 1; world.note("miss", id); error("the store is busy") end
		misses[id] = 0
	end
	world.store = {}
	function world.store:GetAsync(id) trip(id); return world.data[id] end
	function world.store:SetAsync(id, v) trip(id); world.data[id] = v; world.note("saved", id, v) end
	function world.store:UpdateAsync(id, fn) trip(id); local v = fn(world.data[id]); if v ~= nil then world.data[id] = v; world.note("saved", id, v) end; return v end
	return world
end

local checks = 0
local function expect(got, want, what)
	checks += 1
	if got ~= want then error({ what = what, got = got, want = want }, 0) end
end
local function start(seed, failing)
	local world = newWorld(seed, failing); return world, Checkpoint.new(world)
end
local function join(world, game_, id) world.note("join", id); world.delay(0, function() game_:join(id) end) end

local tests = {
	{ "reaching a lantern lights it", function()
		local w, g = start(1); join(w, g, 1); w.wait(5); g:touch(1, 1); expect(w.lit[1][1], 1, "lights of lantern 1")
	end },
	{ "a fall brings you back to it", function()
		local w, g = start(2); join(w, g, 1); w.wait(5); g:touch(1, 1); g:touch(1, 2); expect(g:fall(1), 2, "back at lantern")
	end },
	{ "both feet and a hat count once", function()
		local w, g = start(3); join(w, g, 1); w.wait(5); for _ = 1, 6 do g:touch(1, 1) end; expect(w.lit[1][1], 1, "lights of lantern 1")
	end },
	{ "walking back loses nothing", function()
		local w, g = start(4); join(w, g, 1); w.wait(5); g:touch(1, 3); g:touch(1, 1); expect(g:fall(1), 3, "back at lantern")
	end },
	{ "two couriers keep their own place", function()
		local w, g = start(5); join(w, g, 1); join(w, g, 2); w.wait(5); g:touch(1, 4); g:touch(2, 2); expect(g:fall(1), 4, "first courier"); expect(g:fall(2), 2, "second courier")
	end },
	{ "a new courier starts at the start", function()
		local w, g = start(6); join(w, g, 9); w.wait(5); expect(g:fall(9), 0, "back at lantern")
	end },
	{ "leaving and coming back keeps your place", function()
		local w, g = start(7); join(w, g, 1); w.wait(5); g:touch(1, 5); w.wait(5); g:leave(1); join(w, g, 1); w.wait(5); expect(g:fall(1), 5, "back at lantern")
	end },
	{ "a lantern touched while your place loads", function()
		local w, g = start(10); w.data[1] = 5; join(w, g, 1); w.wait(0.05); g:touch(1, 1); w.wait(20); expect(g:fall(1), 5, "back at lantern"); expect(w.data[1], 5, "saved lantern")
	end },
	{ "a store that fails once still saves", function()
		local w, g = start(8, true); join(w, g, 1); w.wait(9); g:touch(1, 2); w.wait(60); expect(w.data[1], 2, "saved lantern")
	end },
}

-- A random journey: walk on, walk back, fall, rest, leave and come back. Nobody may ever lose a lantern.
local function journey(seed)
	local w, g = start(seed, true); local best, here = {}, {}
	local ids = 1 + seed % 3
	for id = 1, ids do best[id], here[id] = 0, 0; join(w, g, id) end
	w.wait(5)
	local ok, err = pcall(function()
		for _ = 1, 6 + seed % 20 do
			local id, dice = math.random(1, ids), math.random()
			if dice < 0.55 then
				here[id] = math.clamp(here[id] + (if math.random() < 0.8 then 1 else -2), 1, LANTERNS); w.note("walk", id, here[id])
				for _ = 1, math.random(1, 4) do g:touch(id, here[id]) end
				best[id] = math.max(best[id], here[id]); w.wait(math.random() * 3)
			elseif dice < 0.75 then
				local back = g:fall(id); w.note("fall", id, back); expect(back, best[id], "fell, back at lantern"); here[id] = back; w.wait(1)
			elseif dice < 0.9 then w.wait(math.random() * 4)
			else
				w.wait(40); g:leave(id); w.note("leave", id); w.wait(1); join(w, g, id); w.wait(5)
				local back = g:fall(id); w.note("back", id, back); expect(back, best[id], "came back at lantern"); here[id] = back
			end
		end
		w.wait(40)
		for id = 1, ids do expect(w.data[id] or 0, best[id], "saved lantern") end
	end)
	return ok, err, w.trace
end

local function text(v) return if type(v) == "string" then '"' .. v:gsub('[\\"]', "\\%0"):gsub("\n", " ") .. '"' else tostring(v) end
local function traceOf(t) local o = {}; for i, e in t do o[i] = string.format('[%.2f,"%s",%d,%d]', e[1], e[2], e[3], e[4]) end; return "[" .. table.concat(o, ",") .. "]" end
local function report(name, ok, err, trace, extra)
	local why = ""
	if not ok then why = if type(err) == "table" then `,"what":{text(err.what)},"got":{text(err.got)},"want":{text(err.want)}` else `,"what":{text(tostring(err))}` end
	emit(`"test":{text(name)},"ok":{ok},"checks":{checks}{why}{extra or ""}{if trace then ',"trace":' .. traceOf(trace) else ""}`)
end
local failed = 0
for _, t in tests do
	local ok, err = pcall(t[2]); if not ok then failed += 1 end; report(t[1], ok, err)
end
for seed = 1, 500 do
	local ok, err, trace = journey(seed); if not ok then failed += 1 end
	report("journey " .. seed, ok, err, trace, `,"journey":{seed}`)
end
emit(`"done":true,"tests":{#tests + 500},"failed":{failed},"checks":{checks}`)
return if failed > 0 then 1 else 0
