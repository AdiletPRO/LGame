@tool
extends Node3D
## Процедурная лоу-поли деревня с референс-карты: участок полиции, магазин,
## дома, усадьба на холме, амбар, река с мостом, место преступления у леса.
## Строится в _ready из примитивов; у каждого здания — StaticBody3D-коллайдер.
## Правки делаются параметрами функций ниже (позиции зданий — в _build_map).

var _mats: Dictionary = {}
var _rng: RandomNumberGenerator = RandomNumberGenerator.new()


func _ready() -> void:
	# @tool: в редакторе дети могли сохраниться в сцену — не дублируем при пересборке.
	for child: Node in get_children():
		remove_child(child)
		child.free()
	_rng.seed = 12345
	_build_map()


# --- Карта ---------------------------------------------------------------------

func _build_map() -> void:
	_build_ground()
	_build_roads()
	_build_river_and_bridge()
	_build_hill_and_manor()
	_build_building("PoliceOffice", Vector3(-25, 0, 14), 65.0, 9.0, 6.0, 3.4, Color8(168, 100, 70), Color8(104, 106, 110), 0.7, {"sign": "POLICE", "flat_roof": true})
	_build_building("Store", Vector3(0, 0, 2), -8.0, 7.0, 5.0, 3.2, Color8(232, 216, 178), Color8(146, 64, 44), 1.4, {"sign": "STORE", "awning": true})
	_build_building("HouseWest", Vector3(-13, 0, -2), 12.0, 6.0, 5.0, 3.0, Color8(236, 222, 186), Color8(104, 76, 50), 1.3, {})
	_build_building("HouseSouth", Vector3(6, 0, 21), 178.0, 6.5, 5.0, 3.2, Color8(238, 232, 218), Color8(76, 82, 96), 1.3, {})
	_build_building("Barn", Vector3(27, 0, 21), -32.0, 8.0, 6.0, 4.2, Color8(168, 52, 46), Color8(84, 78, 74), 2.2, {"barn": true})
	_build_shed(Vector3(-15, 0, -25), 20.0)
	_build_well(Vector3(-2, 0, 7))
	_build_crime_scene(Vector3(-14, 0, -20))
	_build_police_car(Vector3(-18.5, 0, 19.5), 24.0)
	_build_tractor(Vector3(19.5, 0, 15.5), -35.0)
	_build_signpost(Vector3(-6, 0, 11))
	_build_fences()
	for pos: Vector3 in [Vector3(-6, 0, 16), Vector3(4, 0, 9), Vector3(14, 0, 8), Vector3(-11, 0, -14)]:
		_build_lantern_post(pos)
	_scatter_nature()
	_build_scatter_props()


func _build_ground() -> void:
	var grass: Material = _mat("grass", Color8(100, 142, 74))
	var ground: MeshInstance3D = _add_box(self, "Ground", Vector3(0, -0.06, 0), Vector3(130, 0.12, 95), grass)
	ground.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# Коллайдер земли — единая плоскость для игрока и NPC.
	var body: StaticBody3D = StaticBody3D.new()
	body.name = "GroundCollision"
	add_child(body)
	var shape: CollisionShape3D = CollisionShape3D.new()
	var box: BoxShape3D = BoxShape3D.new()
	box.size = Vector3(130, 0.2, 95)
	shape.shape = box
	shape.position = Vector3(0, -0.1, 0)
	body.add_child(shape)
	# Лоскуты травы другого оттенка.
	var shades: Array[Color] = [Color8(108, 150, 82), Color8(92, 134, 68), Color8(116, 158, 88)]
	for i: int in range(10):
		var pos := Vector3(_rng.randf_range(-48.0, 48.0), 0.015, _rng.randf_range(-36.0, 34.0))
		var r: float = _rng.randf_range(3.0, 7.0)
		var patch: MeshInstance3D = _add_cyl(self, "GrassPatch%d" % i, pos, r, r, 0.03, _mat("grass%d" % i, shades[i % shades.size()]), 9)
		patch.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


func _build_roads() -> void:
	var roads: Node3D = _node(self, "Roads", Vector3.ZERO)
	var chains: Array = [
		[Vector3(-48, 0, 8), Vector3(-25, 0, 11), Vector3(-6, 0, 12), Vector3(12, 0, 15), Vector3(30, 0, 19), Vector3(48, 0, 24)],
		[Vector3(-6, 0, 12), Vector3(-9, 0, -4), Vector3(-12, 0, -16), Vector3(-14, 0, -19)],
		[Vector3(12, 0, 15), Vector3(20, 0, 7), Vector3(27, 0, -3)],
		[Vector3(27, 0, -3), Vector3(34, 0, -16), Vector3(37, 0, -23)],
		[Vector3(-25, 0, 11), Vector3(-26, 0, 2), Vector3(-24, 0, -10)],
	]
	for chain: Array in chains:
		for i: int in range(chain.size() - 1):
			_road_segment(roads, chain[i], chain[i + 1], 4.6)


func _build_river_and_bridge() -> void:
	var water: Material = _mat("water", Color8(84, 162, 202), 0.9, 0.0)
	var sand: Material = _mat("sand", Color8(204, 182, 132))
	var pts: Array = [Vector3(-4, 0, -44), Vector3(14, 0, -40), Vector3(26, 0, -32), Vector3(33, 0, -20), Vector3(38, 0, -6), Vector3(43, 0, 9), Vector3(48, 0, 24)]
	for i: int in range(pts.size() - 1):
		_flat_segment(self, "RiverBed%d" % i, pts[i], pts[i + 1], 9.0, 0.012, sand)
		var w: MeshInstance3D = _flat_segment(self, "River%d" % i, pts[i], pts[i + 1], 7.4, 0.045, water)
		w.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# Мост через реку к усадьбе: центр русла, направление вдоль дороги на холм.
	var bridge: Node3D = _node(self, "Bridge", Vector3(34, 0, -13))
	bridge.rotation_degrees.y = 152.0
	var wood: Material = _mat("bridge_wood", Color8(146, 106, 66))
	var wood_dark: Material = _mat("wood_dark", Color8(110, 78, 48))
	for i: int in range(11):
		var t: float = -5.0 + float(i) * 1.0
		var arc_y: float = 0.55 + (1.0 - pow(absf(t) / 5.5, 2.0)) * 0.85
		_add_box(bridge, "Plank%d" % i, Vector3(0, arc_y, t), Vector3(4.4, 0.12, 0.92), wood, Vector3(rad_to_deg(atan2(0.85 * -2.0 * t / 30.25, 1.0)), 0, 0))
	for side: float in [-1.0, 1.0]:
		_beam(bridge, Vector3(2.05 * side, 1.2, -5.2), Vector3(2.05 * side, 2.0, 0), 0.09, wood_dark)
		_beam(bridge, Vector3(2.05 * side, 2.0, 0), Vector3(2.05 * side, 1.2, 5.2), 0.09, wood_dark)
		for pz: float in [-4.5, -1.5, 1.5, 4.5]:
			var post_y: float = 1.45 - pow(absf(pz) / 5.5, 2.0) * 0.4
			_add_box(bridge, "BridgePost", Vector3(2.05 * side, post_y - 0.5, pz), Vector3(0.12, 1.1, 0.12), wood_dark)
	_add_box(bridge, "BridgeSupportL", Vector3(-1.6, 0.3, 0), Vector3(0.25, 0.7, 3.0), wood_dark)
	_add_box(bridge, "BridgeSupportR", Vector3(1.6, 0.3, 0), Vector3(0.25, 0.7, 3.0), wood_dark)
	_add_box(bridge, "BridgeSupportEndA", Vector3(-1.6, 0.35, -4.8), Vector3(0.25, 0.75, 1.2), wood_dark)
	_add_box(bridge, "BridgeSupportEndB", Vector3(1.6, 0.35, 4.8), Vector3(0.25, 0.75, 1.2), wood_dark)


func _build_hill_and_manor() -> void:
	var hill_mat: Material = _mat("hill", Color8(96, 134, 66))
	var hill: MeshInstance3D = _add_cyl(self, "ManorHill", Vector3(38, 0.65, -28), 8.5, 11.5, 1.3, hill_mat, 18, Vector3.ZERO, Vector3(1, 1, 0.85))
	hill.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_build_building("Manor", Vector3(38, 1.3, -28), -35.0, 11.0, 8.0, 6.4, Color8(146, 142, 132), Color8(58, 60, 70), 2.4, {"floors": 2})
	# Мёртвое дерево у усадьбы.
	var dead_mat: Material = _mat("dead_wood", Color8(96, 84, 72))
	var dead: Node3D = _node(self, "DeadTree", Vector3(45, 1.3, -21))
	_add_cyl(dead, "DeadTrunk", Vector3(0, 1.6, 0), 0.09, 0.22, 3.2, dead_mat, 7, Vector3(0, 0, 6))
	_beam(dead, Vector3(0.1, 2.4, 0), Vector3(-1.2, 3.4, 0.3), 0.13, dead_mat)
	_beam(dead, Vector3(0.05, 2.0, 0), Vector3(0.9, 2.7, 0.5), 0.09, dead_mat)
	_beam(dead, Vector3(0.15, 2.9, 0), Vector3(1.1, 3.8, -0.2), 0.11, dead_mat)


func _build_crime_scene(center: Vector3) -> void:
	var scene_node: Node3D = _node(self, "CrimeScene", center)
	var dirt: MeshInstance3D = _add_cyl(scene_node, "DirtPatch", Vector3.ZERO, 5.2, 5.6, 0.05, _mat("dirt", Color8(178, 144, 96)), 14)
	dirt.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# Жёлтая лента: стойки по периметру + провисающие отрезки-tape.
	var tape_mat: Material = _mat("tape", Color8(242, 194, 48), 0.8, 0.0)
	var post_mat: Material = _mat("metal_dark", Color8(52, 54, 58), 0.5, 0.4)
	var corners: Array[Vector3] = [Vector3(-6, 0, -4.5), Vector3(6, 0, -4.5), Vector3(6, 0, 4.5), Vector3(-6, 0, 4.5)]
	var tops: Array[Vector3] = []
	for corner: Vector3 in corners:
		_add_cyl(scene_node, "TapePost", corner + Vector3(0, 0.5, 0), 0.035, 0.035, 1.0, post_mat, 6)
		tops.append(corner + Vector3(0, 0.95, 0))
	for i: int in range(tops.size()):
		var a: Vector3 = tops[i]
		var b: Vector3 = tops[(i + 1) % tops.size()]
		var mid: Vector3 = (a + b) * 0.5 + Vector3(0, -0.14, 0)
		_beam(scene_node, a, mid, 0.045, tape_mat, true)
		_beam(scene_node, mid, b, 0.045, tape_mat, true)
	# Маркеры улик.
	var marker_mat: Material = _mat("evidence", Color8(240, 120, 40), 0.8, 0.0)
	for marker_pos: Vector3 in [Vector3(-1.8, 0, 0.6), Vector3(1.4, 0, -1.2), Vector3(0.2, 0, 2.2)]:
		_add_cyl(scene_node, "EvidenceMarker", marker_pos + Vector3(0, 0.14, 0), 0.001, 0.13, 0.28, marker_mat, 8)


func _build_well(pos: Vector3) -> void:
	var well: Node3D = _node(self, "Well", pos)
	var stone: Material = _mat("stone", Color8(150, 148, 142))
	var wood: Material = _mat("wood_dark", Color8(110, 78, 48))
	_add_cyl(well, "WellBase", Vector3(0, 0.42, 0), 0.82, 0.92, 0.85, stone, 10)
	_add_cyl(well, "WellHole", Vector3(0, 0.86, 0), 0.62, 0.62, 0.04, _mat("well_dark", Color8(30, 34, 40)), 10)
	for side: float in [-1.0, 1.0]:
		_add_box(well, "WellPost", Vector3(0.85 * side, 1.05, 0), Vector3(0.10, 2.1, 0.10), wood)
	_roof_panels(well, 2.3, 1.9, 1.95, 0.55, _mat("well_roof", Color8(140, 84, 58)))


func _build_shed(pos: Vector3, rot_y: float) -> void:
	_build_building("Shed", pos, rot_y, 3.2, 2.6, 2.1, Color8(140, 110, 76), Color8(96, 78, 58), 0.9, {"no_windows": true})


func _build_signpost(pos: Vector3) -> void:
	var sign: Node3D = _node(self, "Signpost", pos)
	var wood: Material = _mat("wood_dark", Color8(110, 78, 48))
	_add_cyl(sign, "SignPost", Vector3(0, 1.1, 0), 0.05, 0.06, 2.2, wood, 7)
	_add_box(sign, "SignBoard1", Vector3(0.45, 1.85, 0), Vector3(1.1, 0.24, 0.05), _mat("sign_wood", Color8(196, 162, 106)), Vector3(0, -25, 0))
	_add_box(sign, "SignBoard2", Vector3(-0.4, 1.5, 0), Vector3(1.0, 0.24, 0.05), _mat("sign_wood", Color8(196, 162, 106)), Vector3(0, 30, 0))


func _build_lantern_post(pos: Vector3) -> void:
	var post: Node3D = _node(self, "LanternPost", pos)
	var metal: Material = _mat("metal_dark", Color8(52, 54, 58), 0.5, 0.4)
	_add_cyl(post, "Pole", Vector3(0, 1.4, 0), 0.035, 0.05, 2.8, metal, 7)
	var glow: Material = _mat("lantern_glow", Color8(255, 196, 90), 0.4, 0.0, Color(1.0, 0.72, 0.3))
	_add_box(post, "LanternHead", Vector3(0, 2.82, 0), Vector3(0.24, 0.32, 0.24), glow)
	_add_cyl(post, "LanternCap", Vector3(0, 3.05, 0), 0.001, 0.22, 0.16, metal, 4, Vector3(0, 45, 0))
	var light: OmniLight3D = OmniLight3D.new()
	light.name = "LanternLight"
	light.position = Vector3(0, 2.82, 0)
	light.light_color = Color(1.0, 0.76, 0.42)
	light.light_energy = 0.55
	light.omni_range = 6.0
	post.add_child(light)


func _build_police_car(pos: Vector3, rot_y: float) -> void:
	var car: Node3D = _node(self, "PoliceCar", pos)
	car.rotation_degrees.y = rot_y
	_add_box(car, "CarBody", Vector3(0, 0.58, 0), Vector3(1.75, 0.55, 4.3), _mat("car_white", Color8(236, 238, 240)))
	_add_box(car, "CarStripe", Vector3(0, 0.62, 0), Vector3(1.79, 0.16, 4.34), _mat("car_black", Color8(30, 32, 36)))
	_add_box(car, "CarCabin", Vector3(0, 1.08, -0.2), Vector3(1.55, 0.52, 2.1), _mat("car_glass", Color8(48, 64, 84), 0.6, 0.25))
	_add_box(car, "LightBarRed", Vector3(-0.4, 1.42, -0.2), Vector3(0.7, 0.14, 0.3), _mat("light_red", Color8(220, 60, 50), 0.4, 0.0, Color(1, 0.2, 0.15)))
	_add_box(car, "LightBarBlue", Vector3(0.4, 1.42, -0.2), Vector3(0.7, 0.14, 0.3), _mat("light_blue", Color8(60, 110, 230), 0.4, 0.0, Color(0.2, 0.4, 1)))
	var wheel_mat: Material = _mat("car_black", Color8(30, 32, 36))
	for wx: float in [-0.85, 0.85]:
		for wz: float in [-1.45, 1.45]:
			_add_cyl(car, "Wheel", Vector3(wx, 0.34, wz), 0.34, 0.34, 0.22, wheel_mat, 10, Vector3(0, 0, 90))
	_collider(car, Vector3(0, 0.7, 0), Vector3(1.9, 1.4, 4.4))


func _build_tractor(pos: Vector3, rot_y: float) -> void:
	var tractor: Node3D = _node(self, "Tractor", pos)
	tractor.rotation_degrees.y = rot_y
	var red: Material = _mat("tractor_red", Color8(196, 52, 44))
	var black: Material = _mat("car_black", Color8(30, 32, 36))
	_add_box(tractor, "TractorBody", Vector3(0, 0.85, 0.7), Vector3(1.3, 0.9, 2.2), red)
	_add_box(tractor, "TractorCab", Vector3(0, 1.75, -0.9), Vector3(1.35, 1.2, 1.5), black)
	_add_box(tractor, "TractorRoof", Vector3(0, 2.42, -0.9), Vector3(1.5, 0.12, 1.65), red)
	_add_cyl(tractor, "WheelRearL", Vector3(-0.85, 0.62, -1.1), 0.62, 0.62, 0.3, black, 12, Vector3(0, 0, 90))
	_add_cyl(tractor, "WheelRearR", Vector3(0.85, 0.62, -1.1), 0.62, 0.62, 0.3, black, 12, Vector3(0, 0, 90))
	_add_cyl(tractor, "WheelFrontL", Vector3(-0.7, 0.38, 1.7), 0.38, 0.38, 0.24, black, 10, Vector3(0, 0, 90))
	_add_cyl(tractor, "WheelFrontR", Vector3(0.7, 0.38, 1.7), 0.38, 0.38, 0.24, black, 10, Vector3(0, 0, 90))
	_collider(tractor, Vector3(0, 1.0, 0), Vector3(2.1, 2.0, 4.2))


func _build_fences() -> void:
	_fence_run(Vector3(-18, 0, 18), Vector3(-18, 0, 6))
	_fence_run(Vector3(-18, 0, 6), Vector3(-30, 0, 4))
	_fence_run(Vector3(15, 0, 25), Vector3(34, 0, 26))
	_fence_run(Vector3(34, 0, 26), Vector3(36, 0, 14))
	_fence_run(Vector3(2, 0, 26), Vector3(12, 0, 27))
	_fence_run(Vector3(12, 0, 27), Vector3(10, 0, 18))


func _build_scatter_props() -> void:
	var hay: Material = _mat("hay", Color8(224, 186, 104))
	for hay_pos: Vector3 in [Vector3(23, 0.62, 25), Vector3(31, 0.62, 15)]:
		_add_cyl(self, "HayBale", hay_pos, 0.62, 0.62, 0.95, hay, 10, Vector3(0, 0, 90))
	var rock_mat: Material = _mat("rock", Color8(146, 146, 140))
	for i: int in range(14):
		var rock_pos := Vector3(_rng.randf_range(-42.0, 46.0), 0.12, _rng.randf_range(-34.0, 30.0))
		var s: float = _rng.randf_range(0.25, 0.8)
		_add_sphere(self, "Rock%d" % i, rock_pos, s, rock_mat, Vector3(1, 0.55, 0.8), 7, 5)


# --- Здания --------------------------------------------------------------------

func _build_building(bname: String, pos: Vector3, rot_y: float, w: float, d: float, h: float, wall_color: Color, roof_color: Color, rh: float, opts: Dictionary) -> Node3D:
	var group: Node3D = _node(self, bname, pos)
	group.rotation_degrees.y = rot_y
	var wall: Material = _mat(bname + "_wall", wall_color)
	var roof: Material = _mat(bname + "_roof", roof_color)
	_add_box(group, "Plinth", Vector3(0, 0.16, 0), Vector3(w + 0.18, 0.32, d + 0.18), _mat("plinth", Color8(138, 130, 120)))
	_add_box(group, "Walls", Vector3(0, h * 0.5, 0), Vector3(w, h, d), wall)
	# Фронтоны + двускатная крыша (у участка полиции — плоская с парапетом).
	var gable_mat: Material = _mat(bname + "_gable", wall_color, 0.95, 0.0, Color.BLACK, true)
	for gx: float in [-w * 0.5 + 0.06, w * 0.5 - 0.06]:
		var gable: MeshInstance3D = MeshInstance3D.new()
		gable.name = "Gable"
		gable.mesh = _gable_mesh(d - 0.1, rh, 0.12)
		gable.material_override = gable_mat
		gable.position = Vector3(gx, h, 0)
		group.add_child(gable)
	if bool(opts.get("flat_roof", false)):
		_add_box(group, "FlatRoof", Vector3(0, h + 0.14, 0), Vector3(w + 0.5, 0.28, d + 0.5), roof)
		_add_box(group, "RoofUnit", Vector3(-w * 0.25, h + 0.55, -d * 0.2), Vector3(1.4, 0.6, 1.0), _mat("roof_unit", Color8(150, 152, 156)))
	else:
		_roof_panels(group, w, d, h, rh, roof)
	# Дверь спереди (+Z) + ступенька.
	var door_mat: Material = _mat("door", Color8(92, 64, 42))
	_add_box(group, "Door", Vector3(0, 1.05, d * 0.5 + 0.04), Vector3(0.95, 2.1, 0.08), door_mat)
	_add_box(group, "DoorStep", Vector3(0, 0.1, d * 0.5 + 0.35), Vector3(1.3, 0.2, 0.6), _mat("plinth", Color8(138, 130, 120)))
	# Окна: спереди рядно, по бокам реже; второй этаж — если floors=2.
	if not bool(opts.get("no_windows", false)):
		var win_mat: Material = _mat("window", Color8(104, 142, 168), 0.7, 0.0, Color(0.12, 0.22, 0.3))
		var floors: int = int(opts.get("floors", 1))
		for floor_i: int in range(floors):
			var wy: float = 1.7 + float(floor_i) * 1.9
			if wy > h - 0.6:
				break
			for wx: float in [-w * 0.32, w * 0.32]:
				_add_box(group, "WindowF", Vector3(wx, wy, d * 0.5 + 0.015), Vector3(0.52, 0.66, 0.04), win_mat)
			_add_box(group, "WindowL", Vector3(-w * 0.5 - 0.015, wy, 0), Vector3(0.04, 0.66, 0.52), win_mat)
			_add_box(group, "WindowR", Vector3(w * 0.5 + 0.015, wy, 0), Vector3(0.04, 0.66, 0.52), win_mat)
	# Дымоход.
	_add_box(group, "Chimney", Vector3(w * 0.27, h + rh * 0.62, -d * 0.16), Vector3(0.5, rh + 0.7, 0.5), _mat("chimney", Color8(150, 110, 96)))
	# Навес магазина / большие ворота амбара + вывеска.
	if bool(opts.get("awning", false)):
		_add_box(group, "Awning", Vector3(0, 2.45, d * 0.5 + 0.55), Vector3(w * 0.8, 0.08, 1.3), _mat("awning", Color8(226, 120, 80)), Vector3(18, 0, 0))
	if bool(opts.get("barn", false)):
		_add_box(group, "BarnDoor", Vector3(0, 1.5, d * 0.5 + 0.05), Vector3(2.6, 3.0, 0.1), _mat("barn_door", Color8(120, 42, 38)))
		var trim: Material = _mat("barn_trim", Color8(238, 232, 220))
		_add_box(group, "BarnDoorCross1", Vector3(0, 1.5, d * 0.5 + 0.12), Vector3(2.7, 0.16, 0.04), trim, Vector3(0, 0, 48))
		_add_box(group, "BarnDoorCross2", Vector3(0, 1.5, d * 0.5 + 0.12), Vector3(2.7, 0.16, 0.04), trim, Vector3(0, 0, -48))
	if opts.has("sign"):
		var label: Label3D = Label3D.new()
		label.name = "Sign"
		label.text = str(opts["sign"])
		label.font_size = 72
		label.pixel_size = 0.011
		label.modulate = Color(1.0, 0.92, 0.6)
		label.outline_size = 10
		label.outline_modulate = Color8(40, 36, 30)
		label.position = Vector3(0, h - 0.4, d * 0.5 + 0.22)
		group.add_child(label)
	_collider(group, Vector3(0, h * 0.5, 0), Vector3(w + 0.25, h + rh * 0.5, d + 0.25))
	return group


func _roof_panels(parent: Node3D, w: float, d: float, eaves_y: float, rh: float, mat: Material) -> void:
	var ov: float = 0.45
	var run: float = d * 0.5 + ov
	var slope: float = sqrt(run * run + rh * rh) + 0.1
	var ang: float = rad_to_deg(atan2(rh, run))
	_add_box(parent, "RoofFront", Vector3(0, eaves_y + rh * 0.5, -run * 0.5), Vector3(w + ov * 2.0, 0.12, slope), mat, Vector3(-ang, 0, 0))
	_add_box(parent, "RoofBack", Vector3(0, eaves_y + rh * 0.5, run * 0.5), Vector3(w + ov * 2.0, 0.12, slope), mat, Vector3(ang, 0, 0))
	_add_box(parent, "RoofRidge", Vector3(0, eaves_y + rh + 0.04, 0), Vector3(w + ov * 2.0 + 0.06, 0.1, 0.2), mat)


func _gable_mesh(depth: float, height: float, thickness: float) -> ArrayMesh:
	# Призма-треугольник: сечение в плоскости ZY, экструзия по X.
	var x0: float = -thickness * 0.5
	var x1: float = thickness * 0.5
	var z0: float = -depth * 0.5
	var z1: float = depth * 0.5
	var a := Vector3(x0, 0, z0)
	var b := Vector3(x0, 0, z1)
	var c := Vector3(x0, height, 0)
	var e := Vector3(x1, 0, z0)
	var f := Vector3(x1, 0, z1)
	var g := Vector3(x1, height, 0)
	var tris: Array = [
		a, e, g, a, g, c, ## передний скат
		b, g, f, b, c, g, ## задний скат
		a, c, b, ## левый торец
		e, f, g, ## правый торец
	]
	var st: SurfaceTool = SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for v: Vector3 in tris:
		st.add_vertex(v)
	st.generate_normals()
	return st.commit()


# --- Природа -------------------------------------------------------------------

func _scatter_nature() -> void:
	var avoid: Array[Vector3] = [
		Vector3(-25, 0, 14), Vector3(0, 0, 2), Vector3(-13, 0, -2), Vector3(6, 0, 21),
		Vector3(27, 0, 21), Vector3(38, 0, -28), Vector3(-14, 0, -20), Vector3(-2, 0, 7),
		Vector3(-6, 0, 12), Vector3(12, 0, 15), Vector3(27, 0, -3),
	]
	var placed: int = 0
	var tries: int = 0
	while placed < 70 and tries < 600:
		tries += 1
		var pos := Vector3(_rng.randf_range(-52.0, 52.0), 0, _rng.randf_range(-40.0, 36.0))
		if _near_any(pos, avoid, 7.5):
			continue
		if pos.z > 9.0 and pos.z < 17.0 and pos.x < 22.0:
			continue ## не сажать деревья на главную дорогу
		if _near_river(pos):
			continue
		var s: float = _rng.randf_range(0.85, 1.35)
		if _rng.randf() < 0.62:
			_pine(pos, s)
		else:
			_deciduous(pos, s)
		placed += 1
	# Густой лес у места преступления (север).
	for i: int in range(9):
		var forest_pos := Vector3(-26.0 + float(i) * 3.2 + _rng.randf_range(-1.0, 1.0), 0, -27.0 + _rng.randf_range(-2.5, 2.0))
		_pine(forest_pos, _rng.randf_range(1.0, 1.4))
	# Трава-пучки.
	var grass_mat: Material = _mat("grass_tuft", Color8(82, 132, 62))
	for i: int in range(46):
		var tuft_pos := Vector3(_rng.randf_range(-48.0, 48.0), 0.16, _rng.randf_range(-36.0, 32.0))
		if tuft_pos.z > 9.0 and tuft_pos.z < 17.0 and tuft_pos.x < 22.0:
			continue
		_add_cyl(self, "GrassTuft", tuft_pos, 0.001, 0.16, 0.34, grass_mat, 6)


func _pine(pos: Vector3, s: float) -> void:
	var tree: Node3D = _node(self, "Pine", pos)
	var trunk: Material = _mat("trunk", Color8(110, 78, 50))
	var greens: Array[Color] = [Color8(46, 102, 52), Color8(56, 114, 56), Color8(40, 92, 48)]
	var green: Material = _mat("pine_green", greens[_rng.randi_range(0, 2)])
	_add_cyl(tree, "Trunk", Vector3(0, 0.6 * s, 0), 0.09 * s, 0.14 * s, 1.2 * s, trunk, 7)
	_add_cyl(tree, "Cone1", Vector3(0, 1.9 * s, 0), 0.001, 1.15 * s, 1.7 * s, green, 9)
	_add_cyl(tree, "Cone2", Vector3(0, 3.0 * s, 0), 0.001, 0.85 * s, 1.5 * s, green, 9)
	_add_cyl(tree, "Cone3", Vector3(0, 4.0 * s, 0), 0.001, 0.55 * s, 1.3 * s, green, 9)
	_tree_collider(tree, s)


func _deciduous(pos: Vector3, s: float) -> void:
	var tree: Node3D = _node(self, "Deciduous", pos)
	var trunk: Material = _mat("trunk", Color8(110, 78, 50))
	var palettes: Array[Color] = [Color8(82, 140, 66), Color8(196, 152, 58), Color8(200, 106, 46), Color8(100, 152, 76)]
	var leaf: Material = _mat("leaf", palettes[_rng.randi_range(0, 3)])
	_add_cyl(tree, "Trunk", Vector3(0, 1.1 * s, 0), 0.10 * s, 0.17 * s, 2.2 * s, trunk, 7, Vector3(_rng.randf_range(-4.0, 4.0), 0, _rng.randf_range(-4.0, 4.0)))
	_add_sphere(tree, "Canopy1", Vector3(0, 2.9 * s, 0), 1.25 * s, leaf, Vector3.ONE, 7, 5)
	_add_sphere(tree, "Canopy2", Vector3(0.8 * s, 2.3 * s, 0.3 * s), 0.85 * s, leaf, Vector3.ONE, 7, 5)
	_add_sphere(tree, "Canopy3", Vector3(-0.8 * s, 2.4 * s, -0.3 * s), 0.8 * s, leaf, Vector3.ONE, 7, 5)
	_tree_collider(tree, s)


func _tree_collider(tree: Node3D, s: float) -> void:
	var body: StaticBody3D = StaticBody3D.new()
	body.name = "TrunkCollision"
	tree.add_child(body)
	var shape: CollisionShape3D = CollisionShape3D.new()
	var cyl: CylinderShape3D = CylinderShape3D.new()
	cyl.radius = 0.22 * s
	cyl.height = 1.6 * s
	shape.shape = cyl
	shape.position = Vector3(0, 0.8 * s, 0)
	body.add_child(shape)


func _fence_run(a: Vector3, b: Vector3) -> void:
	var wood: Material = _mat("fence_wood", Color8(146, 112, 70))
	var length: float = a.distance_to(b)
	var steps: int = maxi(1, int(length / 1.9))
	var prev_top := Vector3.ZERO
	var prev_mid := Vector3.ZERO
	for i: int in range(steps + 1):
		var p: Vector3 = a.lerp(b, float(i) / float(steps))
		_add_box(self, "FencePost", p + Vector3(0, 0.45, 0), Vector3(0.11, 0.9, 0.11), wood)
		if i > 0:
			_beam(self, prev_mid, p + Vector3(0, 0.62, 0), 0.06, wood)
			_beam(self, prev_top, p + Vector3(0, 0.82, 0), 0.06, wood)
		prev_mid = p + Vector3(0, 0.62, 0)
		prev_top = p + Vector3(0, 0.82, 0)


# --- Низкоуровневые помощники ---------------------------------------------------

func _near_any(pos: Vector3, points: Array[Vector3], radius: float) -> bool:
	for p: Vector3 in points:
		if Vector2(pos.x - p.x, pos.z - p.z).length() < radius:
			return true
	return false


func _near_river(pos: Vector3) -> bool:
	var river_pts: Array[Vector3] = [Vector3(14, 0, -40), Vector3(26, 0, -32), Vector3(33, 0, -20), Vector3(38, 0, -6), Vector3(43, 0, 9)]
	return _near_any(pos, river_pts, 6.5)


func _collider(parent: Node3D, pos: Vector3, size: Vector3) -> void:
	var body: StaticBody3D = StaticBody3D.new()
	body.name = "Collision"
	parent.add_child(body)
	var shape: CollisionShape3D = CollisionShape3D.new()
	var box: BoxShape3D = BoxShape3D.new()
	box.size = size
	shape.shape = box
	shape.position = pos
	body.add_child(shape)


func _road_segment(parent: Node3D, a: Vector3, b: Vector3, width: float) -> void:
	var mat: Material = _mat("dirt_road", Color8(172, 138, 90))
	var seg: MeshInstance3D = _flat_segment(parent, "Road", a, b, width, 0.03, mat)
	seg.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


func _flat_segment(parent: Node3D, seg_name: String, a: Vector3, b: Vector3, width: float, y: float, mat: Material) -> MeshInstance3D:
	var mid: Vector3 = (a + b) * 0.5
	var length: float = a.distance_to(b) + width * 0.6
	var yaw: float = rad_to_deg(atan2(b.x - a.x, b.z - a.z))
	return _add_box(parent, seg_name, Vector3(mid.x, y, mid.z), Vector3(width, 0.05, length), mat, Vector3(0, yaw, 0))


func _beam(parent: Node3D, a: Vector3, b: Vector3, thickness: float, mat: Material, flat: bool = false) -> MeshInstance3D:
	var mid: Vector3 = (a + b) * 0.5
	var length: float = a.distance_to(b)
	var yaw: float = rad_to_deg(atan2(b.x - a.x, b.z - a.z))
	var pitch: float = rad_to_deg(asin(clampi((b.y - a.y) / maxf(length, 0.001), -1.0, 1.0)))
	var size: Vector3 = Vector3(thickness, thickness * 0.45, length) if flat else Vector3(thickness, thickness, length)
	return _add_box(parent, "Beam", mid, size, mat, Vector3(-pitch, yaw, 0))


func _node(parent: Node3D, node_name: String, pos: Vector3) -> Node3D:
	var n: Node3D = Node3D.new()
	n.name = node_name
	n.position = pos
	parent.add_child(n)
	return n


func _mat(mat_name: String, color: Color, roughness: float = 0.95, metallic: float = 0.0, emission: Color = Color.BLACK, cull_disabled: bool = false) -> Material:
	var key: String = mat_name + ("#" + str(color.to_rgba32())) + ("#cull" if cull_disabled else "")
	if _mats.has(key):
		return _mats[key]
	var m: StandardMaterial3D = StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = roughness
	m.metallic = metallic
	if emission != Color.BLACK:
		m.emission_enabled = true
		m.emission = emission
		m.emission_energy_multiplier = 0.7
	if cull_disabled:
		m.cull_mode = BaseMaterial3D.CULL_DISABLED
	_mats[key] = m
	return m


func _add_box(parent: Node3D, node_name: String, pos: Vector3, size: Vector3, mat: Material, rot_deg: Vector3 = Vector3.ZERO) -> MeshInstance3D:
	var mesh: BoxMesh = BoxMesh.new()
	mesh.size = size
	return _instance(parent, node_name, mesh, mat, pos, rot_deg, Vector3.ONE)


func _add_cyl(parent: Node3D, node_name: String, pos: Vector3, r_top: float, r_bottom: float, height: float, mat: Material, sides: int = 10, rot_deg: Vector3 = Vector3.ZERO, scl: Vector3 = Vector3.ONE) -> MeshInstance3D:
	var mesh: CylinderMesh = CylinderMesh.new()
	mesh.top_radius = r_top
	mesh.bottom_radius = r_bottom
	mesh.height = height
	mesh.radial_segments = sides
	mesh.rings = 1
	return _instance(parent, node_name, mesh, mat, pos, rot_deg, scl)


func _add_sphere(parent: Node3D, node_name: String, pos: Vector3, radius: float, mat: Material, scl: Vector3 = Vector3.ONE, radial: int = 9, rings: int = 7) -> MeshInstance3D:
	var mesh: SphereMesh = SphereMesh.new()
	mesh.radius = radius
	mesh.height = radius * 2.0
	mesh.radial_segments = radial
	mesh.rings = rings
	return _instance(parent, node_name, mesh, mat, pos, Vector3.ZERO, scl)


func _instance(parent: Node3D, node_name: String, mesh: Mesh, mat: Material, pos: Vector3, rot_deg: Vector3, scl: Vector3) -> MeshInstance3D:
	var mi: MeshInstance3D = MeshInstance3D.new()
	mi.name = node_name
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	mi.rotation_degrees = rot_deg
	mi.scale = scl
	parent.add_child(mi)
	return mi
