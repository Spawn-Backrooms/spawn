// Runs a Luau file with the real Luau engine. `import` loads another file beside it, `emit` prints a line with the real time in front.
use mlua::{Lua, MultiValue, Value};
use std::time::Instant;
fn main() {
    let (file, t0, lua) = (std::env::args().nth(1).expect("a file"), Instant::now(), Lua::new());
    let g = lua.globals();
    g.set("emit", lua.create_function(move |_, s: String| { println!("{{\"us\":{},{}}}", t0.elapsed().as_micros(), s); Ok(()) }).unwrap()).unwrap();
    g.set("import", lua.create_function(|l, n: String| -> mlua::Result<Value> {
        l.load(std::fs::read_to_string(&n).map_err(mlua::Error::external)?).set_name(format!("@{n}")).eval() }).unwrap()).unwrap();
    let code = std::fs::read_to_string(&file).unwrap();
    match lua.load(code).set_name(format!("@{file}")).eval::<MultiValue>() {
        Ok(v) => std::process::exit(match v.into_iter().next() { Some(Value::Integer(n)) => n as i32, Some(Value::Number(n)) => n as i32, _ => 0 }),
        Err(e) => { eprintln!("{e}"); std::process::exit(2) }
    }
}
