/-
The reward calculation of `web/lib/rewards.ts`, in whole cents, and three facts
about it:

  1. `spent_le`   rewarded spend never exceeds the spend there is;
  2. `cap_le`     no rule goes past its cap, even when many purchases share it;
  3. `value_mono` spending more on a purchase never lowers its reward.

This proves the method, not the TypeScript. The same facts are checked on the
real code, with random cards, in `web/lib/__tests__/rewards.test.ts`. Fact 3 is
proved for one purchase at a time; the tests cover the whole invoice.

Check with `lean proofs/CardValue.lean`. No dependencies.
-/

/-- A rule that covers a purchase. `chance` is how likely it applies, 0 to 100. -/
structure Opt where
  rule : Nat
  rate : Nat
  chance : Nat
  chance_le : chance ≤ 100

structure Line where
  rule : Nat
  spend : Nat
  rate : Nat

/-- Spend each rule can still take before its cap. -/
abbrev Room := Nat → Nat

def Room.set (room : Room) (rule left : Nat) : Room :=
  fun r => if r = rule then left else room r

def take (o : Opt) (left : Nat) (room : Room) : Nat :=
  min (left * o.chance / 100) (room o.rule)

/-- One purchase: each rule takes what it can, the rest goes to the next. -/
def fill : List Opt → Nat → Room → List Line × Room
  | [], _, room => ([], room)
  | o :: os, left, room =>
    let s := take o left room
    let rest := fill os (left - s) (room.set o.rule (room o.rule - s))
    (⟨o.rule, s, o.rate⟩ :: rest.1, rest.2)

/-- The whole invoice: purchases in order, sharing the caps. -/
def fillAll : List (Nat × List Opt) → Room → List Line × Room
  | [], room => ([], room)
  | (amount, opts) :: ps, room =>
    let first := fill opts amount room
    let rest := fillAll ps first.2
    (first.1 ++ rest.1, rest.2)

def spent : List Line → Nat
  | [] => 0
  | l :: ls => l.spend + spent ls

def spentOn (rule : Nat) : List Line → Nat
  | [] => 0
  | l :: ls => (if l.rule = rule then l.spend else 0) + spentOn rule ls

def value : List Line → Nat
  | [] => 0
  | l :: ls => l.spend * l.rate + value ls

def invoice : List (Nat × List Opt) → Nat
  | [] => 0
  | (amount, _) :: ps => amount + invoice ps

theorem spent_append (a b : List Line) : spent (a ++ b) = spent a + spent b := by
  induction a with
  | nil => simp [spent]
  | cons l ls ih => simp [spent, ih]; omega

theorem spentOn_append (r : Nat) (a b : List Line) :
    spentOn r (a ++ b) = spentOn r a + spentOn r b := by
  induction a with
  | nil => simp [spentOn]
  | cons l ls ih => simp [spentOn, ih]; omega

theorem take_le_left (o : Opt) (left : Nat) (room : Room) : take o left room ≤ left := by
  have h : left * o.chance ≤ left * 100 := Nat.mul_le_mul_left left o.chance_le
  unfold take
  omega

theorem take_le_room (o : Opt) (left : Nat) (room : Room) : take o left room ≤ room o.rule :=
  Nat.min_le_right _ _

/-! ### 1. Rewarded spend never exceeds the spend there is -/

theorem fill_spent_le (opts : List Opt) (left : Nat) (room : Room) :
    spent (fill opts left room).1 ≤ left := by
  induction opts generalizing left room with
  | nil => simp [fill, spent]
  | cons o os ih =>
    have h := ih (left - take o left room) (room.set o.rule (room o.rule - take o left room))
    have t := take_le_left o left room
    simp only [fill, spent]
    omega

theorem spent_le (ps : List (Nat × List Opt)) (room : Room) :
    spent (fillAll ps room).1 ≤ invoice ps := by
  induction ps generalizing room with
  | nil => simp [fillAll, spent, invoice]
  | cons p ps ih =>
    obtain ⟨amount, opts⟩ := p
    have h := ih (fill opts amount room).2
    have f := fill_spent_le opts amount room
    simp only [fillAll, spent_append, invoice]
    omega

/-! ### 2. No rule goes past its cap -/

theorem fill_room (opts : List Opt) (left : Nat) (room : Room) (r : Nat) :
    spentOn r (fill opts left room).1 + (fill opts left room).2 r = room r := by
  induction opts generalizing left room with
  | nil => simp [fill, spentOn]
  | cons o os ih =>
    have h := ih (left - take o left room) (room.set o.rule (room o.rule - take o left room))
    have t := take_le_room o left room
    simp only [fill, spentOn]
    by_cases e : r = o.rule
    · subst e
      simp only [Room.set, ite_true] at h ⊢
      omega
    · have e' : o.rule ≠ r := fun x => e x.symm
      simp only [Room.set, ite_eq_right e] at h
      simp only [ite_eq_right e']
      omega

theorem cap_le (ps : List (Nat × List Opt)) (room : Room) (r : Nat) :
    spentOn r (fillAll ps room).1 ≤ room r := by
  induction ps generalizing room with
  | nil => simp [fillAll, spentOn]
  | cons p ps ih =>
    obtain ⟨amount, opts⟩ := p
    have h := ih (fill opts amount room).2
    have f := fill_room opts amount room r
    simp only [fillAll, spentOn_append]
    omega

/-! ### 3. Spending more on a purchase never lowers its reward -/

/-- With more to spend, a rule takes at least as much and leaves at least as much. -/
theorem take_mono (o : Opt) {a b : Nat} (room : Room) (h : a ≤ b) :
    take o a room ≤ take o b room ∧ a - take o a room ≤ b - take o b room := by
  obtain ⟨d, rfl⟩ := Nat.le.dest h
  have hd : d * o.chance ≤ d * 100 := Nat.mul_le_mul_left d o.chance_le
  have ha : a * o.chance ≤ a * 100 := Nat.mul_le_mul_left a o.chance_le
  have split : (a + d) * o.chance = a * o.chance + d * o.chance := Nat.add_mul a d o.chance
  unfold take
  rw [split]
  omega

theorem fill_value_mono (opts : List Opt) (distinct : (opts.map Opt.rule).Nodup)
    {a b : Nat} (h : a ≤ b) (room room' : Room)
    (same : ∀ o ∈ opts, room o.rule = room' o.rule) :
    value (fill opts a room).1 ≤ value (fill opts b room').1 := by
  induction opts generalizing a b room room' with
  | nil => simp [fill, value]
  | cons o os ih =>
    have head : room o.rule = room' o.rule := same o (by simp)
    have eq : take o b room' = take o b room := by unfold take; rw [head]
    obtain ⟨more, rest⟩ := take_mono o room h
    simp only [List.map_cons, List.nodup_cons] at distinct
    simp only [fill, value, eq]
    refine Nat.add_le_add (Nat.mul_le_mul_right o.rate more) (ih distinct.2 rest _ _ ?_)
    intro p hp
    have ne : p.rule ≠ o.rule := fun e => distinct.1 (e ▸ List.mem_map_of_mem hp)
    simp only [Room.set, ite_eq_right ne]
    exact same p (by simp [hp])

/-- Same, after the card's own monthly limit on rewards. -/
theorem value_mono (opts : List Opt) (distinct : (opts.map Opt.rule).Nodup)
    {a b : Nat} (h : a ≤ b) (room : Room) (cap : Nat) :
    min (value (fill opts a room).1) cap ≤ min (value (fill opts b room).1) cap := by
  have m := fill_value_mono opts distinct h room room (fun _ _ => rfl)
  omega
