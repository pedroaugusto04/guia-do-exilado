-- Minimal pure-Lua fallback for `lua-utf8` used only when the native C module
-- (`lua-utf8.dll` on Windows or `lua-utf8.so` on Unix) is not available.
local function chars(s)
	local out = {}
	local i, n = 1, #s
	while i <= n do
		local b = string.byte(s, i)
		local step = b < 0x80 and 1 or b < 0xE0 and 2 or b < 0xF0 and 3 or 4
		out[#out + 1] = string.sub(s, i, i + step - 1)
		i = i + step
	end
	return out
end

return {
	reverse = function(s)
		local c = chars(tostring(s or ""))
		local out = {}
		for i = #c, 1, -1 do
			out[#out + 1] = c[i]
		end
		return table.concat(out)
	end,
	sub = function(s, i, j)
		local c = chars(tostring(s or ""))
		local n = #c
		i = i or 1
		if i < 0 then i = n + i + 1 end
		if i < 1 then i = 1 end
		j = j or n
		if j < 0 then j = n + j + 1 end
		if j > n then j = n end
		if i > j then return "" end
		return table.concat(c, "", i, j)
	end,
	len = function(s)
		return #chars(tostring(s or ""))
	end,
	gsub = string.gsub,
	find = string.find,
	match = string.match,
	gmatch = string.gmatch,
	lower = string.lower,
	upper = string.upper,
}
