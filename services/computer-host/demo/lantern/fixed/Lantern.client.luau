-- On each player's own screen: the lamp lights, the ring glows and the flag goes up.
local CollectionService = game:GetService("CollectionService")
local TweenService = game:GetService("TweenService")
local lit = game:GetService("ReplicatedStorage"):WaitForChild("LanternLit")
local GLOW = Color3.fromRGB(255, 194, 77)

lit.OnClientEvent:Connect(function(number)
	for _, model in CollectionService:GetTagged("CheckpointLantern") do
		if model:GetAttribute("Number") == number then
			for _, name in { "Glass", "Letter", "Glow" } do
				local part = model:FindFirstChild(name, true)
				if part then part.Material = Enum.Material.Neon; part.Color = GLOW end
			end
			local arm = model:FindFirstChild("FlagHinge", true) -- a Motor6D where the model's Flag point is
			if arm then
				TweenService:Create(arm, TweenInfo.new(0.5, Enum.EasingStyle.Back), { Transform = CFrame.Angles(math.pi, 0, 0) }):Play()
			end
		end
	end
end)
