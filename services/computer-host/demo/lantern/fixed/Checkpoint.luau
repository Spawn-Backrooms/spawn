-- Saves a courier's place each time they reach a lantern.
local Checkpoint = {}
Checkpoint.__index = Checkpoint

local TRIES, PAUSE = 6, 2

function Checkpoint.new(world)
	return setmetatable({ world = world, reached = {} }, Checkpoint)
end

-- A courier comes into the game: light every lantern they had.
function Checkpoint:join(id)
	local ok, saved, try = false, 0, 0
	repeat -- a failed load is not a new courier
		try += 1
		ok, saved = pcall(function()
			return self.world.store:GetAsync(id)
		end)
	until ok or try == TRIES
	local at = math.max(ok and saved or 0, self.reached[id] or 0)
	self.reached[id] = at
	for lantern = 1, at do
		self.world.light(id, lantern)
	end
	return at
end

-- The store can fail for a moment, so try again after a pause.
function Checkpoint:save(id, lantern, try)
	local ok = pcall(function()
		-- a late retry must never undo a newer save
		self.world.store:UpdateAsync(id, function(saved)
			return math.max(saved or 0, lantern)
		end)
	end)
	if not ok and try < TRIES then
		self.world.delay(PAUSE, function()
			self:save(id, lantern, try + 1)
		end)
	end
end

-- Any part of a courier touches a lantern.
function Checkpoint:touch(id, lantern)
	if lantern <= (self.reached[id] or 0) then
		return
	end
	self.reached[id] = lantern
	self.world.light(id, lantern)
	self.world.delay(0, function()
		self:save(id, lantern, 1)
	end)
end

-- A courier falls: this is the lantern they come back to.
function Checkpoint:fall(id)
	return self.reached[id] or 0
end

function Checkpoint:leave(id)
	self.reached[id] = nil
end

return Checkpoint
