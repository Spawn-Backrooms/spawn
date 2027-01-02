-- Puts the checkpoint rules to work on every lantern in the game.
local DataStoreService = game:GetService("DataStoreService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local CollectionService = game:GetService("CollectionService")
local Checkpoint = require(ReplicatedStorage.Checkpoint)

local lit = ReplicatedStorage.LanternLit -- each player's own game lights their lanterns
local checkpoint = Checkpoint.new({
	store = DataStoreService:GetDataStore("Lanterns"),
	delay = task.delay,
	light = function(id, lantern)
		local player = Players:GetPlayerByUserId(id)
		if player then lit:FireClient(player, lantern) end
	end,
})

local lanterns = {}
for _, model in CollectionService:GetTagged("CheckpointLantern") do
	lanterns[model:GetAttribute("Number")] = model
	model.Base.Touched:Connect(function(part)
		local player = Players:GetPlayerFromCharacter(part.Parent)
		if player then checkpoint:touch(player.UserId, model:GetAttribute("Number")) end
	end)
end

Players.PlayerAdded:Connect(function(player)
	player.CharacterAdded:Connect(function(character)
		local lantern = lanterns[checkpoint:fall(player.UserId)]
		if lantern then
			task.defer(character.PivotTo, character, lantern:GetPivot() * CFrame.new(0, 4, -6))
		end
	end)
	checkpoint:join(player.UserId)
end)
Players.PlayerRemoving:Connect(function(player) checkpoint:leave(player.UserId) end)
