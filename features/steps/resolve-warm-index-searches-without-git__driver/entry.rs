// Appended to a temporary copy of src/main.rs, whose original main is renamed.
#[path = "index/git.rs"]
mod acceptance_head_git;

fn main() {
    use std::io::BufRead;
    let args: Vec<String> = std::env::args().collect();
    let root = std::fs::canonicalize(&args[2]).unwrap();
    if args[1] == "head" {
        let checkout = acceptance_head_git::discover(&root).unwrap();
        for _ in std::io::stdin().lock().lines() {
            println!("{}", checkout.head_commit().unwrap_or_default());
            std::io::stdout().flush().unwrap();
        }
    } else {
        for file in files_to_search(&root, &args[3]).unwrap() {
            println!("{file}");
        }
    }
}
