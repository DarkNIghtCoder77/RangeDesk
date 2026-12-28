// Keep the rest of the GNU tools first on PATH while using LLVM's space-safe RC.
fn main(){
 let status=std::process::Command::new(std::env::var_os("RC").unwrap()).args(std::env::args_os().skip(1)).status().unwrap();
 std::process::exit(status.code().unwrap_or(1));
}
