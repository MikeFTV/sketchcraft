# The core of SketchUp's Ruby API, for running SketchUp scripts in SketchCraft.
#
# Scripts run against a copy of what they build (lengths in inches, as in
# SketchUp) and each change is recorded as a SketchCraft command; the app then
# replays the commands, so one undo step per command, and nothing changes if
# the script fails. Compiled with Opal; runs in the plugin sandbox (no files,
# no network). What isn't here raises a clear "not supported yet" error.

module SC
  M_PER_IN = 0.0254
  # UI.inputbox stops the run to ask the app for a form (Exception, not StandardError: scripts rescue those)
  class NeedsInput < Exception; end
  @n = 0
  @ctx = nil # the group being added to (nil: the model)

  def self.name_for
    @n += 1
    "rb#{`globalThis.__runId`}_#{@n}"
  end

  # a Ruby value as a plain JavaScript one (for the journal)
  def self.js(v)
    if v.is_a?(Hash)
      o = `{}`
      v.each { |k, x| `#{o}[#{k.to_s}] = #{SC.js(x)}` }
      o
    elsif v.is_a?(Array)
      v.map { |x| SC.js(x) }
    elsif v.nil?
      `null`
    elsif v.is_a?(Symbol) || v.is_a?(String)
      v.to_s
    else
      v
    end
  end

  # record one SketchCraft command, inside the right group
  # (a script can't queue more than MAX_COMMANDS: each one is replayed, and a loop could add millions)
  MAX_COMMANDS = 10_000

  def self.emit(cmd, ctx = :same)
    raise "this script made more than #{MAX_COMMANDS} changes in one run, so it was stopped" if `globalThis.__journal.length` > MAX_COMMANDS
    if ctx != :same && ctx != @ctx
      `globalThis.__journal.push({cmd: "close"})` if @ctx
      `globalThis.__journal.push({cmd: "edit", id: #{SC.js(ctx.cid)}})` if ctx
      @ctx = ctx
    end
    `globalThis.__journal.push(#{SC.js(cmd)})`
  end

  def self.ctx; @ctx; end
  def self.ctx=(c); @ctx = c; end

  # The model as it was when the script started (the app sends a snapshot:
  # lengths in inches, ids as SketchCraft's). Builds faces, edges, groups,
  # components, materials and tags without recording anything, links each edge
  # to the faces it bounds, and returns every entity by id.
  def self.load_model(model, snap)
    by_id = {}
    `(#{snap}.materials || [])`.each { |m| model.materials.load(`#{m}.name`, `#{m}.color`) }
    tags = `#{snap}.tags || {}`
    `Object.keys(#{tags})`.each { |t| model.layers.load(t, `#{tags}[#{t}]`) }
    # (what comes from JavaScript is null, not nil, when it's missing)
    layer = lambda { |t| `#{t} == null` ? nil : model.layers.load(t, true) }
    material = lambda { |n| `#{n} == null` ? nil : model.materials[n] }

    # groups (parents first: a group's parent may come later in the list)
    groups = {}
    pending = `#{snap}.groups || []`.to_a
    until pending.empty?
      ready, pending = pending.partition { |g| `#{g}.parent == null` || groups[`#{g}.parent`] }
      ready = pending.shift(pending.length) if ready.empty? # a broken parent link: top level
      ready.each do |g|
        par = `#{g}.parent == null` ? nil : groups[`#{g}.parent`]
        grp = Sketchup::Group.new(`String(#{g}.id)`, par, `#{g}.name || ""`)
        grp.instance_variable_set(:@existing, true)
        grp.instance_variable_set(:@hidden, `!!#{g}.hidden`)
        grp.instance_variable_set(:@locked, `!!#{g}.locked`)
        grp.instance_variable_set(:@layer, layer.call(`#{g}.tag`))
        (par ? par.entities : model.entities).keep(grp)
        groups[`#{g}.id`] = grp
        by_id[`#{g}.id`] = grp
      end
    end

    # component definitions and their placements
    defs = {}
    `#{snap}.components || []`.each do |c|
      d = model.definitions.add(`#{c}.name || ("Component " + #{c}.id)`)
      d.instance_variable_set(:@existing_id, `#{c}.id`)
      defs[`#{c}.id`] = d
    end
    `#{snap}.instances || []`.each do |i|
      par = `#{i}.parent == null` ? nil : groups[`#{i}.parent`]
      d = defs[`#{i}.component`] || model.definitions.add(`#{i}.name || "Component"`)
      inst = Sketchup::ComponentInstance.new(`String(#{i}.id)`, par, d)
      inst.instance_variable_set(:@existing, true)
      inst.instance_variable_set(:@name, `#{i}.name || ""`)
      inst.instance_variable_set(:@hidden, `!!#{i}.hidden`)
      inst.instance_variable_set(:@layer, layer.call(`#{i}.tag`))
      inst.instance_variable_set(:@transformation, Geom::Transformation.new(`#{i}.transform`.to_a)) if `Array.isArray(#{i}.transform) && #{i}.transform.length === 16`
      d.instances.push(inst)
      (par ? par.entities : model.entities).keep(inst)
      by_id[`#{i}.id`] = inst
    end

    # edges, keyed by their two ends (either way round) to find each face's own
    key = lambda { |p| p.map { |c| (c * 1000).round }.join(",") }
    edge_at = {}
    verts = {} # by SketchCraft vertex id, shared by the edges that meet there
    vert_at = {} # by position (and group), for faces' corners
    vertex = lambda do |vid, pt, g|
      v = `#{vid} == null` ? nil : (verts[vid] ||= Sketchup::Vertex.new(pt, `String(#{vid})`))
      v ||= Sketchup::Vertex.new(pt)
      vert_at["#{g}|#{key.call(pt)}"] ||= v
      by_id[vid] = v unless `#{vid} == null`
      v
    end
    `#{snap}.edges || []`.each do |e|
      a, b = `#{e}.a`.to_a, `#{e}.b`.to_a
      par = `#{e}.group == null` ? nil : groups[`#{e}.group`]
      edge = Sketchup::Edge.new(`String(#{e}.id)`, a, b)
      edge.instance_variable_set(:@existing, true)
      edge.instance_variable_set(:@soft, `!!#{e}.soft`)
      edge.instance_variable_set(:@parent_ctx, par)
      edge.instance_variable_set(:@faces, [])
      g = `#{e}.group == null` ? "" : `String(#{e}.group)`
      va = vertex.call(`#{e}.va`, a, g)
      vb = vertex.call(`#{e}.vb`, b, g)
      va.edges.push(edge)
      vb.edges.push(edge)
      edge.instance_variable_set(:@va, va)
      edge.instance_variable_set(:@vb, vb)
      (par ? par.entities : model.entities).keep(edge)
      edge_at[[key.call(a), key.call(b)].sort.join("|")] = edge
      by_id[`#{e}.id`] = edge
    end

    `#{snap}.faces || []`.each do |f|
      outer = `#{f}.outer`.to_a.map(&:to_a)
      par = `#{f}.group == null` ? nil : groups[`#{f}.group`]
      face = Sketchup::Face.new(`String(#{f}.id)`, outer, Geom::Vector3d.new(`#{f}.normal`.to_a))
      face.instance_variable_set(:@existing, true)
      face.instance_variable_set(:@parent_ctx, par)
      face.instance_variable_set(:@hidden, `!!#{f}.hidden`)
      face.instance_variable_set(:@material, material.call(`#{f}.material`))
      edges = (0...outer.length).map do |k|
        e = edge_at[[key.call(outer[k]), key.call(outer[(k + 1) % outer.length])].sort.join("|")]
        e ||= Sketchup::Edge.new(nil, outer[k], outer[(k + 1) % outer.length])
        e.faces.push(face) if e.ref
        e
      end
      face.instance_variable_set(:@edges, edges)
      g = `#{f}.group == null` ? "" : `String(#{f}.group)`
      face.instance_variable_set(:@vertices, outer.map { |q| vert_at["#{g}|#{key.call(q)}"] || Sketchup::Vertex.new(q) })
      (par ? par.entities : model.entities).keep(face)
      by_id[`#{f}.id`] = face
    end
    by_id
  end

  # leave any open group at the end
  def self.finish
    `globalThis.__journal.push({cmd: "close"})` if @ctx
    @ctx = nil
  end

  def self.m(p)
    a = SC.pt(p)
    [a[0] * M_PER_IN, a[1] * M_PER_IN, a[2] * M_PER_IN]
  end

  def self.pt(p)
    return [p.x.to_f, p.y.to_f, p.z.to_f] if p.respond_to?(:x) && !p.is_a?(Array)
    a = p.to_a
    [a[0].to_f, a[1].to_f, (a[2] || 0).to_f]
  end

  def self.vec(v)
    a = SC.pt(v)
    Geom::Vector3d.new(a[0], a[1], a[2])
  end

  def self.toast(text)
    `globalThis.__toasts.push(#{text.to_s})`
  end

  def self.unsupported(what)
    raise NotImplementedError, "#{what} isn't supported in SketchCraft yet"
  end

  # a color as 0..1 floats
  def self.rgb(c)
    c = Sketchup::Color.new(c) unless c.is_a?(Sketchup::Color)
    [c.red / 255.0, c.green / 255.0, c.blue / 255.0]
  end

  # what a face, color or name paints with
  def self.paint(ids, m)
    if m.nil?
      SC.emit({ cmd: "paint", ids: ids, color: [0.95, 0.94, 0.91] })
    elsif m.is_a?(Sketchup::Material)
      SC.emit({ cmd: "paint", ids: ids, material: m.name })
    elsif m.is_a?(String) && Sketchup.active_model.materials[m]
      SC.emit({ cmd: "paint", ids: ids, material: m })
    else
      SC.emit({ cmd: "paint", ids: ids, color: SC.rgb(m) })
    end
  end
end

class Numeric
  def inch; to_f; end
  def feet; self * 12.0; end
  def yard; self * 36.0; end
  def m; self / 0.0254; end
  def cm; self / 2.54; end
  def mm; self / 25.4; end
  def km; self / 0.0000254; end
  def mile; self * 63_360.0; end
  def to_inch; to_f; end
  def to_feet; self / 12.0; end
  def to_m; self * 0.0254; end
  def to_cm; self * 2.54; end
  def to_mm; self * 25.4; end
  def to_l; to_f; end
  def degrees; self * Math::PI / 180.0; end
  def radians; self * 180.0 / Math::PI; end
end

class String
  # a length typed with units ("2.5m", "8'", "90cm", "3\"") in inches
  def to_l
    s = strip.downcase
    return $1.to_f * 12.0 + $2.to_f if s =~ /\A(-?[\d.]+)\s*'\s*(-?[\d.]+)\s*"?\z/
    return $1.to_f * 12.0 if s =~ /\A(-?[\d.]+)\s*('|ft|feet)\z/
    return $1.to_f if s =~ /\A(-?[\d.]+)\s*("|in|inch|inches)?\z/
    return $1.to_f / 25.4 if s =~ /\A(-?[\d.]+)\s*mm\z/
    return $1.to_f / 2.54 if s =~ /\A(-?[\d.]+)\s*cm\z/
    return $1.to_f / 0.0254 if s =~ /\A(-?[\d.]+)\s*m\z/
    raise ArgumentError, "can't read #{inspect} as a length"
  end
end

class Array
  def x; self[0]; end
  def y; self[1]; end
  def z; self[2] || 0; end
  def distance(p); Geom::Point3d.new(self).distance(p); end
  def vector_to(p); Geom::Point3d.new(p) - Geom::Point3d.new(self); end
  def offset(v, len = nil); Geom::Point3d.new(self).offset(v, len).to_a; end
  def transform(t); t * Geom::Point3d.new(self); end
end

module Geom
  class Point3d
    attr_accessor :x, :y, :z
    def initialize(*a)
      a = a[0].respond_to?(:to_a) ? SC.pt(a[0]) : [0, 0, 0] if a.length <= 1
      @x = a[0].to_f
      @y = a[1].to_f
      @z = (a[2] || 0).to_f
    end
    def to_a; [@x, @y, @z]; end
    def [](i); to_a[i]; end
    def +(v); v = SC.pt(v); Point3d.new(@x + v[0], @y + v[1], @z + v[2]); end
    def -(o)
      a = SC.pt(o)
      return Vector3d.new(@x - a[0], @y - a[1], @z - a[2]) if o.is_a?(Point3d) || o.is_a?(Array)
      Point3d.new(@x - a[0], @y - a[1], @z - a[2])
    end
    def distance(p); a = SC.pt(p); Math.sqrt((@x - a[0])**2 + (@y - a[1])**2 + (@z - a[2])**2); end
    def offset(v, len = nil)
      v = SC.vec(v)
      v = v.normalize.scale(len) if len
      self + v
    end
    def vector_to(p); Point3d.new(p) - self; end
    def transform(t); t * self; end
    def ==(o); o.respond_to?(:to_a) && distance(o) < 0.001; end
    def to_s; "Point3d(#{@x}, #{@y}, #{@z})"; end
    def inspect; to_s; end
  end

  class Vector3d
    attr_accessor :x, :y, :z
    def initialize(*a)
      a = a[0].respond_to?(:to_a) ? SC.pt(a[0]) : [0, 0, 0] if a.length <= 1
      @x = a[0].to_f
      @y = a[1].to_f
      @z = (a[2] || 0).to_f
    end
    def to_a; [@x, @y, @z]; end
    def [](i); to_a[i]; end
    def length; Math.sqrt(@x * @x + @y * @y + @z * @z); end
    def length=(l); n = normalize; @x, @y, @z = n.x * l, n.y * l, n.z * l; end
    def valid?; length > 1e-9; end
    def normalize; l = length; l < 1e-12 ? Vector3d.new(0, 0, 0) : Vector3d.new(@x / l, @y / l, @z / l); end
    def normalize!; n = normalize; @x, @y, @z = n.x, n.y, n.z; self; end
    def scale(k); Vector3d.new(@x * k, @y * k, @z * k); end
    def reverse; Vector3d.new(-@x, -@y, -@z); end
    def reverse!; @x, @y, @z = -@x, -@y, -@z; self; end
    def +(v); v = SC.pt(v); Vector3d.new(@x + v[0], @y + v[1], @z + v[2]); end
    def -(v); v = SC.pt(v); Vector3d.new(@x - v[0], @y - v[1], @z - v[2]); end
    def dot(v); v = SC.pt(v); @x * v[0] + @y * v[1] + @z * v[2]; end
    alias % dot
    def cross(v); v = SC.pt(v); Vector3d.new(@y * v[2] - @z * v[1], @z * v[0] - @x * v[2], @x * v[1] - @y * v[0]); end
    alias * cross
    def angle_between(v); Math.acos([[normalize.dot(SC.vec(v).normalize), 1.0].min, -1.0].max); end
    def parallel?(v); cross(SC.vec(v)).length < 1e-6 * [length * SC.vec(v).length, 1e-9].max; end
    def samedirection?(v); parallel?(v) && dot(v) > 0; end
    def perpendicular?(v); dot(v).abs < 1e-6; end
    def unitvector?; (length - 1).abs < 1e-6; end
    def transform(t); t.apply_vector(self); end
    def to_s; "Vector3d(#{@x}, #{@y}, #{@z})"; end
    def inspect; to_s; end
  end

  # A transformation: what it does to points, and the moves that make it
  # (so a group can be moved, turned or scaled with SketchCraft commands).
  class Transformation
    attr_reader :ops
    def initialize(arg = nil, ops = nil)
      @ops = ops || []
      if arg.respond_to?(:to_a) && arg.to_a.length == 3 && ops.nil?
        @ops = [[:move, SC.pt(arg)]]
      elsif arg.is_a?(Array) && arg.length == 16
        @ops = [[:matrix, arg.map(&:to_f)]]
      elsif arg.is_a?(Transformation)
        @ops = arg.ops.dup
      end
    end
    # the 16 numbers, column by column, as SketchUp gives them
    def to_a
      m = [1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0]
      o = self * Geom::Point3d.new(0, 0, 0)
      [[1, 0, 0], [0, 1, 0], [0, 0, 1]].each_with_index do |axis, i|
        a = self * Geom::Point3d.new(axis)
        m[i * 4], m[i * 4 + 1], m[i * 4 + 2] = a.x - o.x, a.y - o.y, a.z - o.z
      end
      m[12], m[13], m[14] = o.x, o.y, o.z
      m
    end
    def xaxis; apply_vector(Vector3d.new(1, 0, 0)); end
    def yaxis; apply_vector(Vector3d.new(0, 1, 0)); end
    def zaxis; apply_vector(Vector3d.new(0, 0, 1)); end
    def self.translation(v); new(nil, [[:move, SC.pt(v)]]); end
    def self.rotation(pt, axis, angle); new(nil, [[:rotate, SC.pt(pt), SC.pt(axis), angle.to_f]]); end
    def self.scaling(*a)
      case a.length
      when 1 then new(nil, [[:scale, [0, 0, 0], [a[0].to_f] * 3]])
      when 2 then new(nil, [[:scale, SC.pt(a[0]), [a[1].to_f] * 3]])
      when 3 then new(nil, [[:scale, [0, 0, 0], a.map(&:to_f)]])
      when 4 then new(nil, [[:scale, SC.pt(a[0]), a[1..3].map(&:to_f)]])
      else raise ArgumentError, "scaling takes 1 to 4 values"
      end
    end
    def identity?; @ops.empty?; end
    def origin; self * Geom::Point3d.new(0, 0, 0); end
    # self * other: other first, then self
    def *(o)
      return Transformation.new(nil, o.ops + @ops) if o.is_a?(Transformation)
      p = SC.pt(o)
      @ops.each { |op| p = Transformation.apply(op, p) }
      o.is_a?(Array) ? p : Geom::Point3d.new(p)
    end
    def apply_vector(v)
      a = self * Geom::Point3d.new(SC.pt(v))
      b = self * Geom::Point3d.new(0, 0, 0)
      Vector3d.new(a.x - b.x, a.y - b.y, a.z - b.z)
    end
    def inverse
      Transformation.new(nil, @ops.reverse.map do |op|
        case op[0]
        when :move then [:move, op[1].map { |c| -c }]
        when :rotate then [:rotate, op[1], op[2], -op[3]]
        when :matrix then [:matrix, Transformation.invert(op[1])]
        else [:scale, op[1], op[2].map { |f| 1.0 / f }]
        end
      end)
    end
    # an affine 4x4 (column-major) inverted: the 3x3 part's inverse, then the move
    def self.invert(m)
      a, b, c = m[0], m[4], m[8]
      d, e, f = m[1], m[5], m[9]
      g, h, i = m[2], m[6], m[10]
      det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
      raise ArgumentError, "that transformation can't be undone (it flattens)" if det.abs < 1e-12
      r = [(e * i - f * h), -(b * i - c * h), (b * f - c * e),
           -(d * i - f * g), (a * i - c * g), -(a * f - c * d),
           (d * h - e * g), -(a * h - b * g), (a * e - b * d)].map { |x| x / det }
      t = [m[12], m[13], m[14]]
      tx = -(r[0] * t[0] + r[1] * t[1] + r[2] * t[2])
      ty = -(r[3] * t[0] + r[4] * t[1] + r[5] * t[2])
      tz = -(r[6] * t[0] + r[7] * t[1] + r[8] * t[2])
      [r[0], r[3], r[6], 0, r[1], r[4], r[7], 0, r[2], r[5], r[8], 0, tx, ty, tz, 1]
    end
    def self.apply(op, p)
      case op[0]
      when :move then [p[0] + op[1][0], p[1] + op[1][1], p[2] + op[1][2]]
      when :matrix
        m = op[1]
        [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]
      when :scale
        c, f = op[1], op[2]
        [c[0] + (p[0] - c[0]) * f[0], c[1] + (p[1] - c[1]) * f[1], c[2] + (p[2] - c[2]) * f[2]]
      else
        c, k, t = op[1], Vector3d.new(op[2]).normalize, op[3]
        v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]
        cos, sin = Math.cos(t), Math.sin(t)
        d = k.x * v[0] + k.y * v[1] + k.z * v[2]
        cr = [k.y * v[2] - k.z * v[1], k.z * v[0] - k.x * v[2], k.x * v[1] - k.y * v[0]]
        r = (0..2).map { |i| v[i] * cos + cr[i] * sin + k.to_a[i] * d * (1 - cos) }
        [c[0] + r[0], c[1] + r[1], c[2] + r[2]]
      end
    end
  end

  class BoundingBox
    attr_reader :min, :max
    def initialize; @min = nil; @max = nil; end
    def add(*pts)
      # another box adds its corners; an empty one adds nothing
      pts = pts.flatten.flat_map { |q| q.is_a?(BoundingBox) ? (q.empty? ? [] : [q.min, q.max]) : [q] }
      pts.each do |q|
        a = SC.pt(q)
        @min = @min ? Geom::Point3d.new([@min.x, a[0]].min, [@min.y, a[1]].min, [@min.z, a[2]].min) : Geom::Point3d.new(a)
        @max = @max ? Geom::Point3d.new([@max.x, a[0]].max, [@max.y, a[1]].max, [@max.z, a[2]].max) : Geom::Point3d.new(a)
      end
      self
    end
    def empty?; @min.nil?; end
    def width; empty? ? 0 : @max.x - @min.x; end
    def height; empty? ? 0 : @max.y - @min.y; end
    def depth; empty? ? 0 : @max.z - @min.z; end
    def center; empty? ? Geom::Point3d.new : Geom::Point3d.new((@min.x + @max.x) / 2, (@min.y + @max.y) / 2, (@min.z + @max.z) / 2); end
    def diagonal; empty? ? 0.0 : @min.distance(@max); end
    def valid?; !empty?; end
    def clear; @min = nil; @max = nil; self; end
    def contains?(p)
      return false if empty?
      a = p.is_a?(BoundingBox) ? (return contains?(p.min) && contains?(p.max)) : SC.pt(p)
      (0..2).all? { |i| a[i] >= @min[i] - 1e-9 && a[i] <= @max[i] + 1e-9 }
    end
    # corner 0..7: bit 0 is x (min/max), bit 1 y, bit 2 z, as in SketchUp
    def corner(i)
      return Geom::Point3d.new if empty?
      Geom::Point3d.new((i & 1).zero? ? @min.x : @max.x, (i & 2).zero? ? @min.y : @max.y, (i & 4).zero? ? @min.z : @max.z)
    end
  end
end

X_AXIS = Geom::Vector3d.new(1, 0, 0)
Y_AXIS = Geom::Vector3d.new(0, 1, 0)
Z_AXIS = Geom::Vector3d.new(0, 0, 1)
ORIGIN = Geom::Point3d.new(0, 0, 0)
IDENTITY = Geom::Transformation.new

module Sketchup
  class Color
    attr_accessor :red, :green, :blue, :alpha
    NAMES = { "red" => [255, 0, 0], "green" => [0, 128, 0], "blue" => [0, 0, 255], "white" => [255, 255, 255], "black" => [0, 0, 0],
              "gray" => [128, 128, 128], "grey" => [128, 128, 128], "yellow" => [255, 255, 0], "orange" => [255, 165, 0],
              "brown" => [165, 42, 42], "tan" => [210, 180, 140], "beige" => [245, 245, 220], "purple" => [128, 0, 128],
              "pink" => [255, 192, 203], "cyan" => [0, 255, 255], "magenta" => [255, 0, 255], "silver" => [192, 192, 192] }
    def initialize(*a)
      a = a[0] if a.length == 1 && a[0].is_a?(Array)
      if a.length == 1 && a[0].is_a?(String)
        s = a[0].downcase
        a = s.start_with?("#") ? [s[1, 2].to_i(16), s[3, 2].to_i(16), s[5, 2].to_i(16)] : (NAMES[s] || [200, 200, 200])
      elsif a.length == 1 && a[0].is_a?(Color)
        a = [a[0].red, a[0].green, a[0].blue]
      elsif a.length == 1 && a[0].is_a?(Numeric)
        n = a[0].to_i
        a = [n & 255, (n >> 8) & 255, (n >> 16) & 255]
      end
      @red, @green, @blue = a[0].to_i, a[1].to_i, a[2].to_i
      @alpha = (a[3] || 255).to_i
    end
    def to_a; [@red, @green, @blue, @alpha]; end
  end

  class Entity
    attr_reader :ref
    # how a command names it: what the script made by the name it was made as
    # ("@rb..."), what was in the model by its SketchCraft id
    def cid; @existing ? @ref.to_i : "@" + @ref; end
    def existing?; !!@existing; end
    def entityID; @existing ? @ref.to_i : @ref; end
    def persistent_id; entityID; end
    def typename; self.class.name.split("::").last; end
    def valid?; !@erased; end
    def deleted?; !!@erased; end
    def model; Sketchup.active_model; end
    # what holds it: the model (a group's own entities belong to that group)
    def parent; @parent_ctx ? @parent_ctx.definition : Sketchup.active_model; end
    def attr_dict; @attrs ||= {}; end
    def get_attribute(dict, key, default = nil); (attr_dict[dict] || {}).fetch(key, default); end
    def set_attribute(dict, key, value); (attr_dict[dict] ||= {})[key] = value; value; end
    def attribute_dictionary(name, create = false); attr_dict[name] ||= {} if create; attr_dict[name]; end
    def erase!
      SC.emit({ cmd: "delete", ids: [cid] }) unless @erased
      @erased = true
    end
    def method_missing(name, *_args)
      SC.unsupported("#{self.class.name.split('::').last}##{name}")
    end
    def respond_to_missing?(*_); false; end
  end

  class Drawingelement < Entity
    def material; @material; end
    def material=(m)
      @material = m
      SC.paint([cid], m)
    end
    def layer; @layer || Sketchup.active_model.layers["Layer0"]; end
    def layer=(l)
      @layer = l
      name = l.respond_to?(:name) ? l.name : l.to_s
      SC.emit({ cmd: "tag", ids: [cid], tag: name == "Layer0" || name == "Untagged" ? nil : name })
    end
    def hidden=(h)
      SC.emit({ cmd: h ? "hide" : "unhide", ids: [cid] })
      @hidden = h
    end
    def hidden?; !!@hidden; end
    def visible?; !@hidden; end
  end

  class Vertex < Entity
    def initialize(p, ref = nil)
      @position = Geom::Point3d.new(p)
      @ref = ref
      @existing = !ref.nil?
      @edges = []
    end
    def position; @position; end
    def edges; @edges; end
    def faces; @edges.flat_map(&:faces).uniq; end
    def used_by?(e); @edges.include?(e) || faces.include?(e); end
    def curve_interior?; false; end
    # moving a vertex the model has: one Move by the difference
    def move_by(v)
      d = SC.pt(v)
      return self if d.all? { |c| c.abs < 1e-12 }
      SC.unsupported("moving a vertex the script made (move the model's own vertices)") unless @existing
      SC.emit({ cmd: "move", ids: [cid], by: SC.m(d) })
      @position = @position + d
      self
    end
    def transform!(t); move_by(t * @position - @position); end
  end

  class Edge < Drawingelement
    attr_reader :points
    def initialize(ref, a, b)
      @ref = ref
      @points = [Geom::Point3d.new(a), Geom::Point3d.new(b)]
    end
    def start; @va || Vertex.new(@points[0]); end
    def end; @vb || Vertex.new(@points[1]); end
    def vertices; [start, self.end]; end
    def length; @points[0].distance(@points[1]); end
    def line; [@points[0], @points[1] - @points[0]]; end
    def soft=(v); @soft = v; SC.emit({ cmd: "soften", ids: [cid], soft: v }) if @ref; end
    def smooth=(v); self.soft = v; end
    def soft?; !!@soft; end
    def smooth?; !!@soft; end
    def faces; @faces || []; end
    def curve; nil; end
    def used_by?(e); faces.include?(e); end
    def other_vertex(v); v.position == @points[0] ? self.end : start; end
    def bounds; Geom::BoundingBox.new.add(@points); end
    def common_face(e); (faces & e.faces).first; end
    def reversed_in?(face)
      o = face.outer
      i = (0...o.length).find { |k| o[k] == @points[0] && o[(k + 1) % o.length] == @points[1] }
      i.nil?
    end
  end

  # a circle's or arc's edges: one SketchCraft curve
  class CurveEdge < Edge
    attr_reader :face_ref
    def initialize(face_ref, a, b); @face_ref = face_ref; @ref = face_ref; @points = [Geom::Point3d.new(a), Geom::Point3d.new(b)]; end
  end

  # what scripts test entities against (grep(Sketchup::Text) and the like)
  class Text < Drawingelement; end
  class ConstructionPoint < Drawingelement; end
  class ConstructionLine < Drawingelement; end
  class Dimension < Drawingelement; end
  class DimensionLinear < Dimension; end
  class DimensionRadial < Dimension; end
  class SectionPlane < Drawingelement; end
  class Image < Drawingelement; end
  class Curve < Entity; end
  class ArcCurve < Curve; end
  class Loop < Entity; end

  class Face < Drawingelement
    attr_reader :outer
    def initialize(ref, pts, normal)
      @ref = ref
      @outer = pts.map { |p| Geom::Point3d.new(p) }
      @normal = normal
    end
    def normal; @normal; end
    def vertices; @vertices || @outer.map { |p| Vertex.new(p) }; end
    # the model's own edges when it was in the model; otherwise made from its outline
    def edges; @edges || (0...@outer.length).map { |i| Edge.new(nil, @outer[i], @outer[(i + 1) % @outer.length]) }; end
    def back_material; @back_material; end
    def material; @material; end
    def outer_loop; self; end
    def loops; [self]; end
    def plane
      p = @outer[0]
      [@normal.x, @normal.y, @normal.z, -(@normal.x * p.x + @normal.y * p.y + @normal.z * p.z)]
    end
    def area
      s = Geom::Vector3d.new(0, 0, 0)
      @outer.each_with_index { |p, i| s += Geom::Vector3d.new(p.to_a).cross(Geom::Vector3d.new(@outer[(i + 1) % @outer.length].to_a)) }
      (s.dot(@normal) / 2.0).abs
    end
    def bounds; Geom::BoundingBox.new.add(@outer); end
    # pull along the face's normal (negative pushes in)
    def pushpull(d, copy = false)
      SC.emit({ cmd: "pushpull", face: cid, distance: d.to_f * SC::M_PER_IN, toward: @normal.to_a })
      off = @normal.scale(d.to_f)
      @outer = @outer.map { |p| p + off }
      nil
    end
    def reverse!
      @normal = @normal.reverse
      SC.emit({ cmd: "reverse", ids: [cid] })
      self
    end
    def back_material=(m); @back_material = m; self.material = m; end
    # sweep this face along edges: a circle's edges sweep around its outline,
    # other edges along their points in order
    def followme(path)
      edges = [path].flatten
      raise ArgumentError, "Face#followme needs a path of edges" if edges.empty? || !edges.all? { |e| e.is_a?(Edge) }
      curves = edges.select { |e| e.is_a?(CurveEdge) }.map(&:face_ref).uniq
      if curves.length == 1 && edges.all? { |e| e.is_a?(CurveEdge) }
        SC.emit({ cmd: "follow_me", face: cid, around: "@" + curves[0] })
      else
        pts = [edges[0].points[0]] + edges.map { |e| e.points[1] }
        SC.emit({ cmd: "follow_me", face: cid, points: pts.map { |p| SC.m(p) } })
      end
      true
    end
  end

  class Entities
    include Enumerable
    attr_reader :owner
    def initialize(owner); @owner = owner; @items = []; end
    def each(&b); @items.reject(&:deleted?).each(&b); end
    def to_a; @items.reject(&:deleted?); end
    def length; to_a.length; end
    alias size length
    alias count length
    def [](i); to_a[i]; end
    def model; Sketchup.active_model; end
    def parent; @owner || Sketchup.active_model; end
    def ctx; @owner.is_a?(Group) ? @owner : nil; end

    def keep(e); @items.push(e); e; end

    # a point in this group's own coordinates, where it is in the model (a group
    # the script gave a transformation keeps its geometry in those coordinates)
    def w(p)
      t = @owner.is_a?(Group) ? @owner.transformation : nil
      t.nil? || t.identity? ? p : t * Geom::Point3d.new(SC.pt(p))
    end
    def m(p); SC.m(w(p)); end
    def wv(v)
      t = @owner.is_a?(Group) ? @owner.transformation : nil
      t.nil? || t.identity? ? SC.vec(v) : t.apply_vector(SC.vec(v))
    end

    def add_face(*args)
      # add_face(points) / add_face(edges): one array of them
      args = args[0] if args.length == 1 && args[0].is_a?(Array) && !args[0][0].is_a?(Numeric)
      if args.all? { |a| a.is_a?(CurveEdge) } && args.length > 0 && args.map(&:face_ref).uniq.length == 1
        # a circle's edges: SketchCraft's circle already made the face
        e = args[0]
        return keep(Face.new(e.face_ref, args.map { |x| x.points[0] }, e.instance_variable_get(:@normal) || Z_AXIS))
      end
      pts = args.flat_map { |a| a.is_a?(Edge) ? [a.points[0]] : [a] }.map { |p| SC.pt(p) }
      raise ArgumentError, "a face needs at least 3 points" if pts.length < 3
      ref = SC.name_for
      SC.emit({ cmd: "polygon", points: pts.map { |p| m(p) }, as: ref }, ctx)
      keep(Face.new(ref, pts, Entities.normal_of(pts)))
    end

    # Newell's normal; a face lying on the ground faces down, as in SketchUp
    def self.normal_of(pts)
      n = [0.0, 0.0, 0.0]
      pts.each_with_index do |p, i|
        q = pts[(i + 1) % pts.length]
        n[0] += (p[1] - q[1]) * (p[2] + q[2])
        n[1] += (p[2] - q[2]) * (p[0] + q[0])
        n[2] += (p[0] - q[0]) * (p[1] + q[1])
      end
      v = Geom::Vector3d.new(n).normalize
      v = Geom::Vector3d.new(0, 0, -1) if pts.all? { |p| p[2].abs < 1e-6 } && v.z.abs > 0.999
      v
    end

    def add_line(a, b)
      ref = SC.name_for
      SC.emit({ cmd: "line", points: [m(a), m(b)], as: ref }, ctx)
      keep(Edge.new(ref, SC.pt(a), SC.pt(b)))
    end

    def add_edges(*pts)
      pts = pts[0] if pts.length == 1 && pts[0].is_a?(Array) && !pts[0][0].is_a?(Numeric)
      ref = SC.name_for
      SC.emit({ cmd: "line", points: pts.map { |p| m(p) }, as: ref }, ctx)
      (0...pts.length - 1).map { |i| keep(Edge.new(i == 0 ? ref : nil, SC.pt(pts[i]), SC.pt(pts[i + 1]))) }
    end
    alias add_curve add_edges

    def add_circle(center, normal, radius, segs = 24)
      ref = SC.name_for
      n = SC.vec(normal).normalize
      u = (n.parallel?(Z_AXIS) ? X_AXIS : n.cross(Z_AXIS)).normalize
      wr = radius.to_f * wv(u).length
      SC.emit({ cmd: "circle", center: m(center), normal: wv(n).normalize.to_a, radius: wr * SC::M_PER_IN, segments: segs.to_i, as: ref }, ctx)
      pts = Entities.ring(center, n, radius.to_f, segs.to_i)
      (0...pts.length).map { |i| e = CurveEdge.new(ref, pts[i], pts[(i + 1) % pts.length]); e.instance_variable_set(:@normal, n); keep(e) }
    end

    def add_ngon(center, normal, radius, n = 6); add_circle(center, normal, radius, n); end

    def add_arc(center, xaxis, normal, radius, a0, a1, segs = 12)
      c = SC.pt(center)
      x = SC.vec(xaxis).normalize
      z = SC.vec(normal).normalize
      y = z.cross(x).normalize
      pts = (0..segs).map do |i|
        t = a0 + (a1 - a0) * i / segs.to_f
        [c[0] + radius * (Math.cos(t) * x.x + Math.sin(t) * y.x), c[1] + radius * (Math.cos(t) * x.y + Math.sin(t) * y.y), c[2] + radius * (Math.cos(t) * x.z + Math.sin(t) * y.z)]
      end
      add_edges(pts)
    end

    def self.ring(center, n, r, segs)
      c = SC.pt(center)
      u = (n.parallel?(Z_AXIS) ? X_AXIS : n.cross(Z_AXIS)).normalize
      v = n.cross(u).normalize
      (0...segs).map do |i|
        t = 2 * Math::PI * i / segs
        [c[0] + r * (Math.cos(t) * u.x + Math.sin(t) * v.x), c[1] + r * (Math.cos(t) * u.y + Math.sin(t) * v.y), c[2] + r * (Math.cos(t) * u.z + Math.sin(t) * v.z)]
      end
    end

    def add_group(*ents)
      ents = ents.flatten
      ref = SC.name_for
      if ents.empty?
        SC.emit({ cmd: "begin_group", name: "Group", as: ref }, ctx)
        SC.emit({ cmd: "end_group" })
      else
        SC.emit({ cmd: "group", ids: ents.map { |e| e.cid }, as: ref }, ctx)
      end
      keep(Group.new(ref, ctx))
    end

    def add_instance(defn, t)
      keep(defn.place(t, ctx))
    end

    def add_cpoint(p)
      ref = SC.name_for
      SC.emit({ cmd: "guide", point: m(p), as: ref }, ctx)
      keep(ConstructionPoint.new.tap { |e| e.instance_variable_set(:@ref, ref) })
    end

    def add_cline(p, v, *_)
      ref = SC.name_for
      SC.emit({ cmd: "guide", point: m(p), direction: wv(v).normalize.to_a, as: ref }, ctx)
      keep(ConstructionLine.new.tap { |e| e.instance_variable_set(:@ref, ref) })
    end

    def add_text(text, p, v = nil)
      ref = SC.name_for
      at = v ? SC.pt(Geom::Point3d.new(p) + SC.vec(v)) : SC.pt(p)
      cmd = { cmd: "text", at: m(at), text: text.to_s, as: ref }
      cmd[:leader] = m(p) if v
      SC.emit(cmd, ctx)
      keep(Text.new.tap { |e| e.instance_variable_set(:@ref, ref) })
    end

    def add_dimension_linear(a, b, offset)
      ref = SC.name_for
      SC.emit({ cmd: "dimension", from: m(a), to: m(b), offset: m(SC.pt(offset)), as: ref }, ctx)
      keep(DimensionLinear.new.tap { |e| e.instance_variable_set(:@ref, ref) })
    end

    def erase_entities(*ents)
      list = ents.flatten.reject(&:deleted?)
      return if list.empty?
      SC.emit({ cmd: "delete", ids: list.map { |e| e.cid } })
      list.each { |e| e.instance_variable_set(:@erased, true) }
    end

    def clear!; erase_entities(to_a); end
    # move each vertex by its own vector (the model's own vertices)
    def transform_by_vectors(ents, vectors)
      raise ArgumentError, "one vector per entity" unless ents.length == vectors.length
      ents.each_with_index do |e, i|
        if e.is_a?(Vertex) then e.move_by(vectors[i])
        elsif e.respond_to?(:transform!) then e.transform!(Geom::Transformation.translation(vectors[i]))
        else SC.unsupported("transform_by_vectors on a #{e.class.name.split('::').last}")
        end
      end
      self
    end
    def transform_entities(t, *ents)
      ents.flatten.each { |e| e.respond_to?(:transform!) ? e.transform!(t) : SC.unsupported("transforming a #{e.class.name}") }
    end
    def method_missing(name, *_); SC.unsupported("Entities##{name}"); end
    def respond_to_missing?(*_); false; end
  end

  class Group < Drawingelement
    attr_reader :entities, :parent_ctx
    def initialize(ref, parent_ctx, name = "Group")
      @ref = ref
      @parent_ctx = parent_ctx
      @entities = Entities.new(self)
      @name = name
    end
    def name; @name; end
    def name=(n); @name = n.to_s; SC.emit({ cmd: "rename", id: cid, name: @name }); end
    def definition; self; end
    def transform!(t)
      t.ops.each do |op|
        case op[0]
        when :move then SC.emit({ cmd: "move", ids: [cid], by: SC.m(op[1]) }, @parent_ctx) unless op[1].all? { |c| c.abs < 1e-12 }
        when :rotate then SC.emit({ cmd: "rotate", ids: [cid], center: SC.m(op[1]), axis: SC.vec(op[2]).normalize.to_a, angle: op[3] * 180.0 / Math::PI }, @parent_ctx)
        when :matrix then SC.unsupported("moving a group by a matrix (use translation, rotation or scaling)")
        else SC.emit({ cmd: "scale", ids: [cid], center: SC.m(op[1]), factor: op[2] }, @parent_ctx)
        end
      end
      self
    end
    def move!(t); transform!(t); end
    alias_method :__transform_ops!, :transform!
    def transform!(t)
      __transform_ops!(t)
      @transformation = t * @transformation if @transformation
      self
    end
    def explode; SC.emit({ cmd: "explode", id: cid }); []; end
    def to_component
      ref = SC.name_for
      SC.emit({ cmd: "make_component", ids: [cid], name: @name, as: ref }, @parent_ctx)
      ComponentInstance.new(ref, @parent_ctx, nil)
    end
    # a SketchCraft group keeps its geometry where it is in the model: no transformation of its own
    def transformation; @transformation || Geom::Transformation.new; end
    # an empty group the script made: what's added to it later goes in these
    # coordinates; anything else moves by the difference
    def transformation=(t)
      t = Geom::Transformation.new(t) unless t.is_a?(Geom::Transformation)
      if !existing? && @entities.length.zero?
        @transformation = t
      else
        transform!(t * transformation.inverse)
      end
    end
    def bounds
      b = Geom::BoundingBox.new
      @entities.each { |e| b.add(e.bounds) if e.respond_to?(:bounds) }
      b
    end
    def locked?; !!@locked; end
    def manifold?; SC.unsupported("Group#manifold?"); end
    def locked=(v); @locked = v; SC.emit({ cmd: "lock", ids: [cid], locked: v }); end
    # a SketchCraft group is never shared with another, so it's already unique
    def make_unique; self; end
  end

  class ComponentDefinition < Entity
    attr_reader :name, :entities
    def initialize(name)
      @name = name
      @group = nil
      @entities = DefinitionEntities.new(self)
      @instances = []
    end
    def instances; @instances; end
    def group
      # what the definition holds is built in a group, made a component when first placed
      @group ||= begin
        ref = SC.name_for
        SC.emit({ cmd: "begin_group", name: @name, as: ref }, nil)
        SC.emit({ cmd: "end_group" })
        Group.new(ref, nil, @name)
      end
    end
    def place(t, ctx)
      first = @instances.empty?
      if first
        ref = SC.name_for
        SC.emit({ cmd: "make_component", ids: [group.cid], name: @name, as: ref }, nil)
        @comp = ref
        inst = ComponentInstance.new(ref, nil, self)
        inst.transform!(t) unless t.nil? || (t.respond_to?(:identity?) && t.identity?)
      else
        ref = SC.name_for
        at = t ? (t * Geom::Point3d.new(0, 0, 0)) : Geom::Point3d.new(0, 0, 0)
        SC.emit({ cmd: "place", component: @name, at: SC.m(at), as: ref }, ctx)
        inst = ComponentInstance.new(ref, ctx, self)
      end
      @instances.push(inst)
      inst
    end
  end

  # what a definition holds goes into its building group
  class DefinitionEntities < Entities
    def ctx; @owner.group; end
  end

  class ComponentInstance < Group
    def initialize(ref, parent_ctx, defn)
      super(ref, parent_ctx, defn ? defn.name : "Component")
      @definition = defn
    end
    def definition; @definition; end
  end

  class Definitions
    include Enumerable
    def initialize; @all = {}; end
    def add(name); @all[name.to_s] ||= ComponentDefinition.new(name.to_s); end
    def [](name); @all[name.to_s]; end
    def each(&b); @all.values.each(&b); end
    def length; @all.length; end
    def load(*_); SC.unsupported("DefinitionList#load"); end
  end

  class Material
    attr_reader :name, :color
    def initialize(name); @name = name; @color = Color.new(200, 200, 200); end
    def display_name; @name; end
    def color=(c)
      @color = c.is_a?(Color) ? c : Color.new(c)
      SC.emit({ cmd: "material", name: @name, color: SC.rgb(@color) })
    end
    def alpha=(a); SC.emit({ cmd: "opacity", material: @name, opacity: a.to_f }); end
    def texture=(_); SC.unsupported("Material#texture="); end
  end

  class Materials
    include Enumerable
    def initialize; @all = {}; end
    def add(name)
      n = name.to_s
      n = "#{n} #{@all.length + 1}" if @all[n]
      m = (@all[n] = Material.new(n))
      SC.emit({ cmd: "material", name: n, color: SC.rgb(m.color) })
      m
    end
    def [](name); name.is_a?(Material) ? name : name.is_a?(Integer) ? @all.values[name] : @all[name.to_s]; end
    def each(&b); @all.values.each(&b); end
    def length; @all.length; end
    alias size length
    def current; nil; end
    # one already in the model (no command: it's there)
    def load(name, rgb)
      m = (@all[name.to_s] ||= Material.new(name.to_s))
      m.instance_variable_set(:@color, Color.new((rgb[0] * 255).round, (rgb[1] * 255).round, (rgb[2] * 255).round))
      m
    end
  end

  class Layer
    attr_reader :name
    def initialize(name, visible = true); @name = name; @visible = visible; end
    def display_name; @name == "Layer0" ? "Untagged" : @name; end
    def visible?; @visible; end
    def visible=(v); @visible = v; SC.emit({ cmd: "tag_visible", tag: @name, visible: v }); end
    def valid?; true; end
  end

  class Layers
    include Enumerable
    def initialize; @all = { "Layer0" => Layer.new("Layer0") }; end
    def add(name); @all[name.to_s] ||= Layer.new(name.to_s); end
    def load(name, visible); @all[name.to_s] ||= Layer.new(name.to_s, visible); end
    def [](name); name.is_a?(Integer) ? @all.values[name] : @all[name.to_s]; end
    def each(&b); @all.values.each(&b); end
    def length; @all.length; end
  end

  # what was selected when the script ran: real SketchCraft ids
  class Selected < Group
    def initialize(id, name, kind); @ref_id = id; @name = name; @kind = kind; @entities = Entities.new(self); end
    def ref; @ref_id.to_s; end
    def cid; @ref_id; end
    def entityID; @ref_id; end
    def typename; @kind == "instance" ? "ComponentInstance" : @kind == "face" ? "Face" : "Group"; end
    # the same commands, by real id
    def material=(m); SC.paint([@ref_id], m); end
    def erase!; SC.emit({ cmd: "delete", ids: [@ref_id] }); @erased = true; end
    def transform!(t)
      t.ops.each do |op|
        case op[0]
        when :move then SC.emit({ cmd: "move", ids: [@ref_id], by: SC.m(op[1]) }, nil) unless op[1].all? { |c| c.abs < 1e-12 }
        when :rotate then SC.emit({ cmd: "rotate", ids: [@ref_id], center: SC.m(op[1]), axis: SC.vec(op[2]).normalize.to_a, angle: op[3] * 180.0 / Math::PI }, nil)
        when :matrix then SC.unsupported("moving a group by a matrix (use translation, rotation or scaling)")
        else SC.emit({ cmd: "scale", ids: [@ref_id], center: SC.m(op[1]), factor: op[2] }, nil)
        end
      end
      self
    end
  end

  class Selection
    include Enumerable
    def initialize(items); @items = items; end
    def each(&b); @items.each(&b); end
    def to_a; @items; end
    def length; @items.length; end
    alias size length
    alias count length
    def empty?; @items.empty?; end
    def [](i); @items[i]; end
    def first; @items.first; end
    def clear; end
    def add(*_); end
  end

  # model.options["UnitsOptions"]["LengthUnit"] and the like; SketchCraft's
  # lengths reach scripts in inches, as SketchUp's do
  class OptionsProvider
    include Enumerable
    attr_reader :name
    def initialize(name, values); @name = name; @values = values; end
    def [](k); @values[k.to_s]; end
    def []=(k, v); @values[k.to_s] = v; end
    def key?(k); @values.key?(k.to_s); end
    alias has_key? key?
    def keys; @values.keys; end
    def each(&b); @values.each(&b); end
    def size; @values.size; end
    alias length size
    def add_observer(*_); true; end
    def remove_observer(*_); true; end
  end

  class OptionsManager
    include Enumerable
    def initialize
      @all = {
        "UnitsOptions" => OptionsProvider.new("UnitsOptions", { "LengthUnit" => 0, "LengthFormat" => 0, "LengthPrecision" => 3, "AreaUnit" => 0, "VolumeUnit" => 0, "AngleUnit" => 0, "AnglePrecision" => 1, "LengthSnapEnabled" => false, "LengthSnapLength" => 0.25, "SuppressUnitsDisplay" => false, "ForceInchDisplay" => false }),
        "PageOptions" => OptionsProvider.new("PageOptions", {}),
        "PrintOptions" => OptionsProvider.new("PrintOptions", {}),
        "SlideshowOptions" => OptionsProvider.new("SlideshowOptions", {}),
        "NamedOptions" => OptionsProvider.new("NamedOptions", {}),
      }
    end
    def [](k); k.is_a?(Integer) ? @all.values[k] : @all[k.to_s]; end
    def keys; @all.keys; end
    def each(&b); @all.values.each(&b); end
    def size; @all.size; end
    alias length size
  end

  class Model
    attr_reader :entities, :materials, :definitions, :layers
    def initialize
      @entities = Entities.new(nil)
      @materials = Materials.new
      @definitions = Definitions.new
      @layers = Layers.new
      @by_id = `globalThis.__model == null` ? {} : SC.load_model(self, `globalThis.__model`)
      # the selection: the model's own entities when the snapshot has them
      sel = `globalThis.__selection || []`
      @selection = Selection.new(sel.map { |s| @by_id[`#{s}.id`] || Selected.new(`#{s}.id`, `#{s}.name || ""`, `#{s}.kind`) })
    end
    # an entity in the model by its SketchCraft id (find_entity_by_id)
    def find_entity_by_id(*ids)
      found = ids.flatten.map { |i| @by_id[i.to_i] }
      ids.flatten.length == 1 ? found[0] : found
    end
    alias find_entity_by_persistent_id find_entity_by_id
    def active_entities; @entities; end
    def selection; @selection; end
    def tags; @layers; end
    # an operation is the commands since start_operation: aborting drops them
    # (the app replays only what's left, so nothing of it reaches the model)
    def start_operation(*_); @op_start = `globalThis.__journal.length`; @op_ctx = SC.ctx; true; end
    def commit_operation; @op_start = nil; true; end
    def abort_operation
      `globalThis.__journal.length = #{@op_start || 0}`
      SC.ctx = @op_start ? @op_ctx : nil # the group open when it started, if any, is open again
      @op_start = nil
      true
    end
    def axes; @axes ||= Axes.new; end
    def active_view; @view ||= View.new; end
    def add_observer(*_); true; end
    def remove_observer(*_); true; end
    def get_attribute(dict, key, default = nil); ((@attrs ||= {})[dict] || {}).fetch(key, default); end
    def set_attribute(dict, key, value); ((@attrs ||= {})[dict] ||= {})[key] = value; value; end
    def active_path; nil; end
    def modified?; false; end
    def title; "SketchCraft model"; end
    def path; ""; end
    def options; @options ||= OptionsManager.new; end
    def shadow_info; {}; end
    def bounds; Geom::BoundingBox.new; end
    def method_missing(name, *_); SC.unsupported("Model##{name}"); end
    def respond_to_missing?(*_); false; end
  end

  # the model's axes: SketchCraft's are the world's
  class Axes
    def origin; Geom::Point3d.new(0, 0, 0); end
    def xaxis; Geom::Vector3d.new(1, 0, 0); end
    def yaxis; Geom::Vector3d.new(0, 1, 0); end
    def zaxis; Geom::Vector3d.new(0, 0, 1); end
    def axes; [xaxis, yaxis, zaxis]; end
    def transformation; Geom::Transformation.new; end
    def sketch_plane; [origin, zaxis]; end
  end

  # a script runs away from the viewport: redraw requests are fine, nothing else is there
  class View
    def invalidate; self; end
    def refresh; self; end
    def model; Sketchup.active_model; end
    def method_missing(name, *_); SC.unsupported("View##{name}"); end
    def respond_to_missing?(*_); false; end
  end

  # observers: a script can subclass and add them; they're never called (a run is one go)
  %w[AppObserver ModelObserver EntitiesObserver EntityObserver SelectionObserver ToolsObserver ViewObserver
     DefinitionsObserver DefinitionObserver InstanceObserver MaterialsObserver LayersObserver PagesObserver
     OptionsProviderObserver ShadowInfoObserver RenderingOptionsObserver FrameChangeObserver].each do |n|
    const_set(n, Class.new)
  end
  def self.add_observer(*_); true; end
  def self.remove_observer(*_); true; end

  # settings a script keeps (read_default / write_default): for this run only
  @defaults = {}
  def self.read_default(section, key, default = nil); (@defaults[section.to_s] || {}).fetch(key.to_s, default); end
  def self.write_default(section, key, value); (@defaults[section.to_s] ||= {})[key.to_s] = value; true; end

  @model = nil
  @loaded = {}

  def self.active_model; @model ||= Model.new; end
  def self.version; "24.0.0"; end
  def self.version_number; 24_000_000; end
  def self.is_pro?; true; end
  def self.platform; :platform_win; end
  def self.os_language; "en-US"; end
  def self.temp_dir; "/tmp"; end
  def self.find_support_file(name, *_); name; end
  def self.require(path); `Opal.require(#{path.to_s})`; true; end
  def self.register_extension(ext, load = true)
    `Opal.require(#{ext.path.to_s})` if load && ext.path
    true
  end
  def self.status_text=(t); end
  def self.set_status_text(*_); end
  def self.send_action(*_); true; end
  def self.method_missing(name, *_); SC.unsupported("Sketchup.#{name}"); end
end

class SketchupExtension
  attr_accessor :name, :path, :description, :version, :creator, :copyright
  def initialize(name, path); @name = name; @path = path; end
end

class LanguageHandler
  def initialize(*_); end
  def [](key); key; end
  def GetString(key); key; end
end

module UI
  @items = [] # [label, block]

  def self.items; @items; end
  def self.register(label, blk)
    @items.push([label.to_s, blk])
    `globalThis.__menu.push(#{label.to_s})`
  end

  class Menu
    def initialize(path); @path = path; end
    def add_item(item, &blk)
      if item.is_a?(UI::Command)
        UI.register(item.menu_text, item.proc)
      else
        UI.register(item.to_s, blk)
      end
      UI.items.length
    end
    def add_submenu(name); Menu.new(@path + [name.to_s]); end
    def add_separator; end
    def set_validation_proc(*_); end
  end

  class Command
    attr_accessor :tooltip, :status_bar_text, :small_icon, :large_icon, :menu_text
    attr_reader :proc
    def initialize(label, &blk); @menu_text = label.to_s; @proc = blk; UI.commands.push(self); end
    def set_validation_proc(*_); end
  end

  @commands = []
  @context_handlers = []
  def self.commands; @commands; end

  # right-click items depend on what's selected, and a plugin loads with nothing
  # selected; so (in finish_load) commands it made but put in no menu or toolbar
  # become menu items when it has a context menu handler, whatever the selection
  def self.add_context_menu_handler(&blk); @context_handlers.push(blk); @context_handlers.length; end

  def self.finish_load
    return if @context_handlers.empty?
    @commands.each { |c| register(c.menu_text, c.proc) unless @items.any? { |i| i[0] == c.menu_text } }
  end

  class Toolbar
    include Enumerable
    def initialize(name); @name = name; @cmds = []; end
    def add_item(cmd)
      @cmds.push(cmd)
      UI.register(cmd.menu_text, cmd.proc) unless UI.items.any? { |i| i[0] == cmd.menu_text }
    end
    def add_separator; end
    def show; end
    def restore; end
    def get_last_state; 1; end
    def each(&b); @cmds.each(&b); end
  end

  def self.menu(name = "Plugins"); Menu.new([name.to_s]); end
  def self.messagebox(msg, *_); SC.toast(msg); 1; end
  def self.beep; end
  def self.openURL(*_); true; end

  # inputbox(prompts, defaults, title) or (prompts, defaults, lists, title):
  # the first run asks the app for a form; the run is then repeated with the answers
  def self.inputbox(prompts, defaults = [], lists = nil, title = nil)
    if title.nil? && lists.is_a?(String)
      title = lists
      lists = nil
    end
    k = `globalThis.__askCount++`
    answers = `globalThis.__answers`
    have = `#{answers}.length > #{k}`
    unless have
      `globalThis.__need = {prompts: #{SC.js(prompts.map(&:to_s))}, defaults: #{SC.js(defaults.map { |d| d.nil? ? "" : d.to_s })}, lists: #{SC.js((lists || []).map { |l| l.to_s })}, title: #{(title || "Input").to_s}}`
      # not a StandardError, so a script's own "rescue => e" lets it through
      raise SC::NeedsInput, "__sketchcraft_needs_input__"
    end
    got = `#{answers}[#{k}]`
    prompts.each_with_index.map do |_, i|
      v = `#{got}[#{i}]`
      d = defaults[i]
      if d.is_a?(Integer) then v.to_s.to_i
      elsif d.is_a?(Float)
        s = v.to_s
        s =~ /[a-z'"]/i ? s.to_l : s.to_f
      else v.to_s
      end
    end
  end

  def self.start_timer(*_); SC.unsupported("UI.start_timer"); end
  class HtmlDialog; def initialize(*_); SC.unsupported("UI::HtmlDialog"); end; end
  class WebDialog; def initialize(*_); SC.unsupported("UI::WebDialog"); end; end
end

MB_OK = 0
MB_OKCANCEL = 1
MB_ABORTRETRYIGNORE = 2
MB_YESNOCANCEL = 3
MB_YESNO = 4
MB_RETRYCANCEL = 5
MB_MULTILINE = 16
IDOK = 1
IDCANCEL = 2
IDABORT = 3
IDRETRY = 4
IDIGNORE = 5
IDYES = 6
IDNO = 7

module Kernel
  # SketchUp's sketchup.rb helpers
  def file_loaded?(_f); false; end
  def file_loaded(_f); end
  def add_separator_to_menu(_m); end
end

# what scripts print, collected for the app
class SCOut
  def write(*a); a.each { |s| `globalThis.__out.push(#{s.to_s})` }; nil; end
  def puts(*a); a.each { |s| write(s.to_s + "\n") }; nil; end
  def print(*a); write(*a); end
  def flush; self; end
  def sync=(_); end
end
$stdout = SCOut.new
$stderr = SCOut.new

# require "json": Opal's isn't bundled, so a small one over the browser's JSON
module JSON
  class ParserError < StandardError; end

  def self.from_js(v)
    if `Array.isArray(#{v})`
      `#{v}.map(function (x) { return #{JSON.from_js(`x`)}; })`
    elsif `#{v} === null || #{v} === undefined`
      nil
    elsif `typeof #{v} === "object"`
      h = {}
      `Object.keys(#{v}).forEach(function (k) { #{h[`k`] = JSON.from_js(`#{v}[k]`)}; })`
      h
    else
      v
    end
  end

  def self.parse(s, opts = {})
    out = from_js(`(function () { try { return JSON.parse(#{s.to_s}); } catch (e) { return {__bad__: String(e.message)}; } })()`)
    raise ParserError, out["__bad__"] if out.is_a?(Hash) && out.key?("__bad__")
    opts[:symbolize_names] ? JSON.symbolize(out) : out
  end

  def self.symbolize(v)
    if v.is_a?(Hash) then v.each_with_object({}) { |(k, x), h| h[k.to_sym] = JSON.symbolize(x) }
    elsif v.is_a?(Array) then v.map { |x| JSON.symbolize(x) }
    else v
    end
  end

  def self.to_js(v)
    if v.is_a?(Hash)
      o = `{}`
      v.each { |k, x| `#{o}[#{k.to_s}] = #{JSON.to_js(x)}` }
      o
    elsif v.is_a?(Array) then v.map { |x| JSON.to_js(x) }
    elsif v.nil? then `null`
    elsif v.is_a?(Symbol) || v.is_a?(String) then v.to_s
    elsif v == true || v == false || v.is_a?(Numeric) then v
    else v.respond_to?(:to_h) ? JSON.to_js(v.to_h) : v.to_s
    end
  end

  def self.generate(v, *_); `JSON.stringify(#{JSON.to_js(v)})`; end
  def self.pretty_generate(v, *_); `JSON.stringify(#{JSON.to_js(v)}, null, 2)`; end
  def self.dump(v, *_); generate(v); end
end

class Object
  def to_json(*_); JSON.generate(self); end
end

# the Ruby Console: what's written to it goes where puts goes
class SCConsole
  def show; self; end
  def hide; self; end
  def clear; self; end
  def visible?; false; end
  def write(*a); $stdout.write(*a); end
  def puts(*a); $stdout.puts(*a); end
end
SKETCHUP_CONSOLE = SCConsole.new

# ---- geometry helpers scripts lean on (Geom module functions, points against
# planes and lines, a face as triangles) ----
module Geom
  # a plane as [point, normal] or [a, b, c, d]: its unit normal and d (n·p + d = 0)
  def self.plane_nd(plane)
    if plane.length == 4 && plane.all? { |x| x.is_a?(Numeric) }
      n = Vector3d.new(plane[0], plane[1], plane[2])
      l = n.length
      [n.normalize, plane[3] / l]
    else
      n = SC.vec(plane[1]).normalize
      p = SC.pt(plane[0])
      [n, -(n.x * p[0] + n.y * p[1] + n.z * p[2])]
    end
  end

  # a line as [point, vector] or [point, point]: a point on it and its unit direction
  def self.line_pv(line)
    p = Point3d.new(line[0])
    d = line[1].is_a?(Vector3d) ? line[1] : (Point3d.new(line[1]) - p)
    [p, SC.vec(d).normalize]
  end

  def self.linear_combination(w1, p1, w2, p2)
    a, b = SC.pt(p1), SC.pt(p2)
    r = [w1 * a[0] + w2 * b[0], w1 * a[1] + w2 * b[1], w1 * a[2] + w2 * b[2]]
    p1.is_a?(Vector3d) ? Vector3d.new(r) : Point3d.new(r)
  end

  def self.intersect_line_plane(line, plane)
    p, d = line_pv(line)
    n, k = plane_nd(plane)
    den = n.dot(d)
    return nil if den.abs < 1e-12
    t = -(n.dot(Vector3d.new(p.to_a)) + k) / den
    p.offset(d, t)
  end

  def self.closest_points(l1, l2)
    p1, d1 = line_pv(l1)
    p2, d2 = line_pv(l2)
    w = p1 - p2
    b = d1.dot(d2)
    d, e = d1.dot(w), d2.dot(w)
    den = 1 - b * b
    if den.abs < 1e-12
      [p1, p2.offset(d2, e)]
    else
      s = (b * e - d) / den
      t = (e - b * d) / den
      [p1.offset(d1, s), p2.offset(d2, t)]
    end
  end

  def self.intersect_line_line(l1, l2)
    a, b = closest_points(l1, l2)
    a.distance(b) < 1e-3 ? a : nil
  end

  def self.fit_plane_to_points(*pts)
    pts = pts.flatten(1).map { |p| SC.pt(p) }
    n = Sketchup::Entities.normal_of(pts)
    c = pts.reduce([0, 0, 0]) { |s, p| [s[0] + p[0], s[1] + p[1], s[2] + p[2]] }.map { |x| x / pts.length }
    [n.x, n.y, n.z, -(n.x * c[0] + n.y * c[1] + n.z * c[2])]
  end

  # in the polygon (on its plane), by crossings in its two largest axes
  def self.point_in_polygon_2D(pt, poly, border = false)
    p = SC.pt(pt)
    q = poly.map { |x| SC.pt(x) }
    inside = false
    j = q.length - 1
    q.each_with_index do |a, i|
      b = q[j]
      if border
        ab = Vector3d.new(b[0] - a[0], b[1] - a[1], 0)
        ap = Vector3d.new(p[0] - a[0], p[1] - a[1], 0)
        return true if ab.cross(ap).length < 1e-6 && ap.dot(ab) >= 0 && ap.length <= ab.length
      end
      if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]
        inside = !inside
      end
      j = i
    end
    inside
  end

  class Point3d
    def project_to_plane(plane)
      n, k = Geom.plane_nd(plane)
      offset(n, -(n.dot(Vector3d.new(to_a)) + k))
    end
    def distance_to_plane(plane)
      n, k = Geom.plane_nd(plane)
      (n.dot(Vector3d.new(to_a)) + k).abs
    end
    def on_plane?(plane); distance_to_plane(plane) < 1e-3; end
    def project_to_line(line)
      p, d = Geom.line_pv(line)
      p.offset(d, (self - p).dot(d))
    end
    def distance_to_line(line); distance(project_to_line(line)); end
    def on_line?(line); distance_to_line(line) < 1e-3; end
    def set!(*a); a = a[0].to_a if a.length == 1; @x, @y, @z = a[0].to_f, a[1].to_f, (a[2] || 0).to_f; self; end
    def transform!(t); set!(t * self); end
    def clone; Point3d.new(to_a); end
  end

  class Vector3d
    # vector * vector is the cross product, as in SketchUp; vector * number scales
    def *(v); v.is_a?(Numeric) ? scale(v) : cross(v); end
    def clone; Vector3d.new(to_a); end
    def transform!(t); v = t.apply_vector(self); @x, @y, @z = v.x, v.y, v.z; self; end
    def axes
      z = normalize
      x = (z.parallel?(Z_AXIS) ? X_AXIS.cross(z) : Z_AXIS.cross(z)).normalize
      [x, z.cross(x).normalize, z]
    end
  end

  # what Face#mesh gives: points (1-based) and triangles of their indices
  class PolygonMesh
    attr_reader :points, :polygons
    def initialize(*_); @points = []; @polygons = []; end
    def add_point(p); @points.push(Point3d.new(p)); @points.length; end
    def add_polygon(*pts)
      pts = pts.flatten(1) if pts.length == 1
      idx = pts.map { |p| p.is_a?(Integer) ? p : add_point(p) }
      @polygons.push(idx)
      @polygons.length
    end
    def point_at(i); @points[i.abs - 1]; end
    def count_points; @points.length; end
    def count_polygons; @polygons.length; end
    def polygon_at(i); @polygons[i - 1]; end
    def polygon_points_at(i); @polygons[i - 1].map { |k| point_at(k) }; end
    def point_index(p); (@points.index { |q| q == p } || -1) + 1; end
    def normal_at(_i); SC.unsupported("PolygonMesh#normal_at"); end
    def transform!(t); @points.map! { |p| t * p }; self; end
  end
end

module Sketchup
  class Face
    # its outline cut into triangles (ear clipping, flattened on its own plane)
    def mesh(*_)
      m = Geom::PolygonMesh.new
      pts = @outer
      pts.each { |p| m.add_point(p) }
      ax = @normal.axes
      flat = pts.map { |p| v = Geom::Vector3d.new(p.to_a); [v.dot(ax[0]), v.dot(ax[1])] }
      idx = (0...pts.length).to_a
      cross = lambda { |a, b, c| (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) }
      area = 0
      flat.each_with_index { |a, i| b = flat[(i + 1) % flat.length]; area += a[0] * b[1] - b[0] * a[1] }
      idx.reverse! if area < 0
      guard = 0
      while idx.length > 3 && guard < 10_000
        guard += 1
        ear = (0...idx.length).find do |k|
          i0, i1, i2 = idx[k - 1], idx[k], idx[(k + 1) % idx.length]
          a, b, c = flat[i0], flat[i1], flat[i2]
          next false if cross.call(a, b, c) <= 1e-12
          idx.none? { |j| j != i0 && j != i1 && j != i2 && cross.call(a, b, flat[j]) >= 0 && cross.call(b, c, flat[j]) >= 0 && cross.call(c, a, flat[j]) >= 0 }
        end
        ear ||= 0 # degenerate: cut anyway
        m.add_polygon([idx[ear - 1] + 1, idx[ear] + 1, idx[(ear + 1) % idx.length] + 1])
        idx.delete_at(ear)
      end
      m.add_polygon(idx.map { |i| i + 1 }) if idx.length == 3
      m
    end
  end

  # lengths as the model shows them (the app says which units; inches otherwise)
  def self.units; (`globalThis.__model && globalThis.__model.units`) || "in"; end
  def self.format_length(inches)
    v = inches.to_f
    case units
    when "m" then "#{(v * 0.0254).round(3)}m"
    when "cm" then "#{(v * 2.54).round(1)}cm"
    when "mm" then "#{(v * 25.4).round}mm"
    when "ft"
      ft = (v / 12).floor
      "#{ft}' #{(v - ft * 12).round(2)}\""
    else "#{v.round(3)}\""
    end
  end
  def self.format_area(sq_in)
    v = sq_in.to_f
    case units
    when "m" then "#{(v * 0.00064516).round(3)} m²"
    when "cm" then "#{(v * 6.4516).round(1)} cm²"
    when "mm" then "#{(v * 645.16).round} mm²"
    when "ft" then "#{(v / 144).round(2)} Feet²"
    else "#{v.round(2)} Inches²"
    end
  end
  def self.format_volume(cu_in)
    v = cu_in.to_f
    %w[m cm mm].include?(units) ? "#{(v * 0.000016387064).round(4)} m³" : "#{(v / 1728).round(3)} Feet³"
  end
  def self.format_angle(rad); "#{(rad.to_f * 180 / Math::PI).round(1)}°"; end
  def self.format_degrees(deg); "#{deg.to_f.round(1)}°"; end

  module RegionalSettings
    def self.decimal_separator; "."; end
    def self.list_separator; ","; end
  end
end
