@tool
extends Node3D
## Лоу-поли детектив с референс-листа (A-pose), собран из примитивов Godot.
## Мельчёнки/пивоты: Hips, ShoulderL/ShoulderR, Head — на них вешается анимация.
## Палитра как на листе: тренч tan, жилет navy, перчатки/обувь/ремень коричневые.
## Цвета можно переопределить из detective_player.gd (is_player=false — NPC).

var coat_color: Color = Color8(201, 169, 124)
var hat_color: Color = Color8(185, 155, 110)
var skin_color: Color = Color8(235, 195, 154)

var shoulder_left: Node3D
var shoulder_right: Node3D
var head_pivot: Node3D

var _built: bool = false
var _mats: Dictionary = {}


func _ready() -> void:
	# deferred: родитель (player) успеет выставить цвета в _enter_tree/_ready
	call_deferred("build")


func set_arm_swing(left_swing: float, right_swing: float) -> void:
	if shoulder_left and shoulder_right:
		shoulder_left.rotation.x = left_swing
		shoulder_right.rotation.x = right_swing


func build() -> void:
	if _built:
		return
	_built = true
	# @tool: в редакторе дети могли сохраниться в сцену — пересобираем с нуля.
	for child: Node in get_children():
		remove_child(child)
		child.free()
	_mats.clear()

	var coat: Material = _mat("coat", coat_color)
	var coat_dark: Material = _mat("coat_dark", coat_color.darkened(0.13))
	var hat: Material = _mat("hat", hat_color)
	var hat_band: Material = _mat("hat_band", Color8(74, 58, 40))
	var skin: Material = _mat("skin", skin_color)
	var hair: Material = _mat("hair", Color8(75, 52, 35))
	var navy: Material = _mat("navy", Color8(35, 43, 61))
	var shirt: Material = _mat("shirt", Color8(220, 227, 234))
	var tie: Material = _mat("tie", Color8(134, 66, 58))
	var trousers: Material = _mat("trousers", Color8(62, 58, 51))
	var brown: Material = _mat("brown", Color8(107, 70, 50))
	var dark_brown: Material = _mat("dark_brown", Color8(74, 50, 36))
	var black: Material = _mat("black", Color8(28, 28, 30))
	var silver: Material = _mat("silver", Color8(192, 198, 204), 0.85, 0.35)
	var gold: Material = _mat("gold", Color8(212, 175, 95), 0.85, 0.35)

	_build_legs(trousers, brown, dark_brown)
	_build_torso(coat, coat_dark, navy, shirt, tie, brown, silver, gold, black, dark_brown)
	_build_arm(-1.0, coat, coat_dark, brown, skin) ## ShoulderL: x < 0
	_build_arm(1.0, coat, coat_dark, brown, skin) ## ShoulderR: x > 0
	_build_head(skin, hair, hat, hat_band, black)


func _build_legs(trousers: Material, brown: Material, dark_brown: Material) -> void:
	var hips: Node3D = _node(self, "Hips", Vector3(0, 0.95, 0))
	for side: float in [-1.0, 1.0]:
		var label: String = "L" if side < 0.0 else "R"
		# штанина + ботинок (нос — вперёд, -Z)
		_add_box(hips, "Leg" + label, Vector3(0.11 * side, -0.44, 0), Vector3(0.17, 0.82, 0.19), trousers)
		_add_box(hips, "Shoe" + label, Vector3(0.11 * side, -0.90, -0.05), Vector3(0.14, 0.10, 0.31), brown)
		_add_box(hips, "Sole" + label, Vector3(0.11 * side, -0.955, -0.06), Vector3(0.15, 0.03, 0.32), dark_brown)


func _build_torso(coat: Material, coat_dark: Material, navy: Material, shirt: Material, tie: Material, brown: Material, silver: Material, gold: Material, black: Material, dark_brown: Material) -> void:
	# Нижняя юбка тренча (4-сегментный конус, сплющен по Z) + торс.
	_add_cyl(self, "CoatSkirt", Vector3(0, 0.80, 0), 0.40, 0.48, 0.52, coat, 4, Vector3(0, 45, 0), Vector3(1, 1, 0.66))
	_add_box(self, "CoatTorso", Vector3(0, 1.28, 0), Vector3(0.54, 0.62, 0.30), coat)
	# Жилет, рубашка, галстук — спереди (-Z).
	_add_box(self, "Vest", Vector3(0, 1.29, -0.155), Vector3(0.28, 0.52, 0.04), navy)
	_add_box(self, "Shirt", Vector3(0, 1.52, -0.165), Vector3(0.20, 0.18, 0.04), shirt)
	_add_box(self, "Tie", Vector3(0, 1.40, -0.185), Vector3(0.07, 0.30, 0.02), tie, Vector3(0, 0, 0))
	# Лацканы.
	_add_box(self, "LapelL", Vector3(-0.17, 1.42, -0.165), Vector3(0.10, 0.34, 0.02), coat_dark, Vector3(0, 18, 20))
	_add_box(self, "LapelR", Vector3(0.17, 1.42, -0.165), Vector3(0.10, 0.34, 0.02), coat_dark, Vector3(0, -18, -20))
	# Пуговицы жилета.
	for i: int in range(3):
		_add_cyl(self, "VestButton%d" % i, Vector3(0, 1.16 + 0.13 * float(i), -0.185), 0.018, 0.018, 0.015, gold, 8, Vector3(90, 0, 0))
	# Карманы-клапаны тренча.
	_add_box(self, "PocketL", Vector3(-0.285, 0.88, -0.04), Vector3(0.02, 0.09, 0.16), coat_dark)
	_add_box(self, "PocketR", Vector3(0.285, 0.88, -0.04), Vector3(0.02, 0.09, 0.16), coat_dark)
	# Спина: кокетка и разрез тренча.
	_add_box(self, "BackYoke", Vector3(0, 1.50, 0.155), Vector3(0.50, 0.07, 0.02), coat_dark)
	_add_box(self, "CoatVent", Vector3(0, 0.80, 0.21), Vector3(0.045, 0.46, 0.015), dark_brown, Vector3(-6, 0, 0))
	# Ремень поверх тренча: пряжка, бейдж слева, кобура справа, рация + блокнот.
	_add_box(self, "Belt", Vector3(0, 1.06, 0), Vector3(0.58, 0.10, 0.36), brown)
	_add_box(self, "Buckle", Vector3(0, 1.06, -0.19), Vector3(0.13, 0.07, 0.02), silver)
	_add_cyl(self, "Badge", Vector3(-0.19, 1.06, -0.19), 0.045, 0.045, 0.02, silver, 8, Vector3(90, 0, 0))
	_add_cyl(self, "BadgeCenter", Vector3(-0.19, 1.06, -0.202), 0.022, 0.022, 0.012, gold, 8, Vector3(90, 0, 0))
	_add_box(self, "Holster", Vector3(0.32, 0.96, 0), Vector3(0.09, 0.24, 0.08), dark_brown)
	_add_box(self, "HolsterGrip", Vector3(0.32, 1.10, 0), Vector3(0.05, 0.08, 0.05), black, Vector3(0, 0, -12))
	_add_box(self, "Radio", Vector3(-0.32, 1.10, 0), Vector3(0.07, 0.18, 0.05), black)
	_add_cyl(self, "RadioAntenna", Vector3(-0.345, 1.28, 0), 0.008, 0.008, 0.22, black, 6, Vector3(0, 0, 10))
	_add_box(self, "NotebookPouch", Vector3(0.20, 1.00, -0.19), Vector3(0.12, 0.14, 0.04), dark_brown)
	_add_box(self, "NotebookPaper", Vector3(0.20, 1.075, -0.19), Vector3(0.10, 0.03, 0.035), shirt)


func _build_arm(side: float, coat: Material, coat_dark: Material, brown: Material, skin: Material) -> Node3D:
	# A-pose: пивот в плече, рука свисает вниз-наружу на ~32 градуса.
	var pivot: Node3D = _node(self, "ShoulderL" if side < 0.0 else "ShoulderR", Vector3(0.31 * side, 1.52, 0))
	pivot.rotation_degrees.z = 32.0 * side
	if side < 0.0:
		shoulder_left = pivot
	else:
		shoulder_right = pivot
	_add_sphere(pivot, "ShoulderPad", Vector3.ZERO, 0.105, coat, Vector3(1, 0.9, 1), 10, 6)
	_add_cyl(pivot, "Sleeve", Vector3(0, -0.32, 0), 0.085, 0.062, 0.60, coat, 8) ## верх шире — к запястью уже
	_add_cyl(pivot, "Cuff", Vector3(0, -0.60, 0), 0.068, 0.068, 0.08, coat_dark, 8)
	# Беспалая перчатка + пальцы (кожа) + большой палец.
	_add_box(pivot, "Glove", Vector3(0, -0.72, 0), Vector3(0.095, 0.17, 0.055), brown)
	for i: int in range(3):
		_add_box(pivot, "Finger%d" % i, Vector3(-0.03 + 0.03 * float(i), -0.845, 0), Vector3(0.024, 0.09, 0.045), skin)
	_add_box(pivot, "Thumb", Vector3(0.062 * side, -0.72, -0.01), Vector3(0.03, 0.10, 0.045), skin, Vector3(0, 0, -18.0 * side))
	return pivot


func _build_head(skin: Material, hair: Material, hat: Material, hat_band: Material, black: Material) -> void:
	head_pivot = _node(self, "Head", Vector3(0, 1.68, 0))
	_add_cyl(head_pivot, "Neck", Vector3(0, -0.09, 0), 0.06, 0.07, 0.12, skin, 8)
	_add_sphere(head_pivot, "HeadMesh", Vector3(0, 0.05, 0), 0.155, skin, Vector3(0.92, 1.08, 0.98), 12, 8)
	# Волосы: сфера сдвинута назад/вверх, лицо остаётся открытым.
	_add_sphere(head_pivot, "Hair", Vector3(0, 0.13, 0.06), 0.152, hair, Vector3(0.98, 0.9, 1.0), 12, 8)
	_add_sphere(head_pivot, "EarL", Vector3(-0.145, 0.03, 0), 0.035, skin, Vector3.ONE, 8, 6)
	_add_sphere(head_pivot, "EarR", Vector3(0.145, 0.03, 0), 0.035, skin, Vector3.ONE, 8, 6)
	_add_box(head_pivot, "Nose", Vector3(0, 0.02, -0.155), Vector3(0.04, 0.07, 0.05), skin)
	_add_box(head_pivot, "EyeL", Vector3(-0.055, 0.08, -0.150), Vector3(0.034, 0.02, 0.012), black)
	_add_box(head_pivot, "EyeR", Vector3(0.055, 0.08, -0.150), Vector3(0.034, 0.02, 0.012), black)
	_add_box(head_pivot, "BrowL", Vector3(-0.058, 0.115, -0.140), Vector3(0.045, 0.012, 0.012), hair, Vector3(0, 0, 8))
	_add_box(head_pivot, "BrowR", Vector3(0.058, 0.115, -0.140), Vector3(0.045, 0.012, 0.012), hair, Vector3(0, 0, -8))
	# Шляпа-федора: поля + тулья (конус уже кверху) + тёмная лента, лёгкий наклон вперёд.
	var hat_node: Node3D = _node(head_pivot, "Fedora", Vector3(0, 0.17, 0))
	hat_node.rotation_degrees.x = -6.0
	_add_cyl(hat_node, "Brim", Vector3.ZERO, 0.27, 0.27, 0.022, hat, 16)
	_add_cyl(hat_node, "Crown", Vector3(0, 0.09, 0), 0.155, 0.18, 0.17, hat, 16)
	_add_cyl(hat_node, "HatBand", Vector3(0, 0.035, 0), 0.183, 0.185, 0.055, hat_band, 16)


func _node(parent: Node3D, node_name: String, pos: Vector3) -> Node3D:
	var n: Node3D = Node3D.new()
	n.name = node_name
	n.position = pos
	parent.add_child(n)
	return n


func _mat(mat_name: String, color: Color, metallic: float = 0.0, roughness: float = 0.85) -> Material:
	if _mats.has(mat_name):
		return _mats[mat_name]
	var m: StandardMaterial3D = StandardMaterial3D.new()
	m.albedo_color = color
	m.metallic = metallic
	m.roughness = roughness
	_mats[mat_name] = m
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


func _add_sphere(parent: Node3D, node_name: String, pos: Vector3, radius: float, mat: Material, scl: Vector3 = Vector3.ONE, radial: int = 12, rings: int = 8) -> MeshInstance3D:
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
