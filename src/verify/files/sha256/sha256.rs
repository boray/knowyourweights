//! SHA-256 (FIPS 180-4) in WebAssembly, used by sha256.ts. A round needs the one before it, but the message
//! schedules of four blocks don't depend on each other, so SIMD computes those together.
//!
//! sha256.wasm is built from this file by hand, because Render has no Rust:
//! rustc --edition 2024 --target wasm32-unknown-unknown --crate-type cdylib -C opt-level=3 -C panic=abort -C strip=symbols -C target-feature=+simd128 sha256.rs
#![no_std]
use core::arch::wasm32::*;

const K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be,
    0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
    0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85,
    0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
    0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f,
    0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

fn rotr(x: v128, n: u32) -> v128 {
    v128_or(u32x4_shr(x, n), u32x4_shl(x, 32 - n))
}

/// W + K of four blocks in a row, one block per lane.
fn schedules(data: &[u8; 256]) -> [[u32; 4]; 64] {
    let mut w = [u32x4_splat(0); 64];
    for i in (0..16).step_by(4) {
        // Big-endian words 0 to 3 of each block, then turned from one block per vector to one word per vector.
        let [a, b, c, d] = [0, 64, 128, 192].map(|block| unsafe {
            let words = v128_load(data.as_ptr().add(block + 4 * i) as *const v128);
            i8x16_shuffle::<3, 2, 1, 0, 7, 6, 5, 4, 11, 10, 9, 8, 15, 14, 13, 12>(words, words)
        });
        let (ab, cd) = (i32x4_shuffle::<0, 4, 1, 5>(a, b), i32x4_shuffle::<0, 4, 1, 5>(c, d));
        w[i] = i64x2_shuffle::<0, 2>(ab, cd);
        w[i + 1] = i64x2_shuffle::<1, 3>(ab, cd);
        let (ab, cd) = (i32x4_shuffle::<2, 6, 3, 7>(a, b), i32x4_shuffle::<2, 6, 3, 7>(c, d));
        w[i + 2] = i64x2_shuffle::<0, 2>(ab, cd);
        w[i + 3] = i64x2_shuffle::<1, 3>(ab, cd);
    }
    for i in 16..64 {
        let (a, b) = (w[i - 15], w[i - 2]);
        let s0 = v128_xor(v128_xor(rotr(a, 7), rotr(a, 18)), u32x4_shr(a, 3));
        let s1 = v128_xor(v128_xor(rotr(b, 17), rotr(b, 19)), u32x4_shr(b, 10));
        w[i] = u32x4_add(u32x4_add(w[i - 16], s0), u32x4_add(w[i - 7], s1));
    }
    for i in 0..64 {
        w[i] = u32x4_add(w[i], u32x4_splat(K[i]));
    }
    unsafe { core::mem::transmute(w) }
}

fn rounds(state: &mut [u32; 8], w: &[[u32; 4]; 64], lane: usize) {
    let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
    macro_rules! round {
        ($a:ident $b:ident $c:ident $d:ident $e:ident $f:ident $g:ident $h:ident $i:expr) => {
            let t = $h
                .wrapping_add(w[$i][lane])
                .wrapping_add($g ^ ($e & ($f ^ $g)))
                .wrapping_add($e.rotate_right(6) ^ $e.rotate_right(11) ^ $e.rotate_right(25));
            $d = $d.wrapping_add(t);
            $h = t
                .wrapping_add(($a & $b) | ($c & ($a | $b)))
                .wrapping_add($a.rotate_right(2) ^ $a.rotate_right(13) ^ $a.rotate_right(22));
        };
    }
    for i in (0..64).step_by(8) {
        round!(a b c d e f g h i);
        round!(h a b c d e f g i + 1);
        round!(g h a b c d e f i + 2);
        round!(f g h a b c d e i + 3);
        round!(e f g h a b c d i + 4);
        round!(d e f g h a b c i + 5);
        round!(c d e f g h a b i + 6);
        round!(b c d e f g h a i + 7);
    }
    for (s, v) in state.iter_mut().zip([a, b, c, d, e, f, g, h]) {
        *s = s.wrapping_add(v);
    }
}

/// One 8 MB slice of a file, room for the padding, and what the last group of four may read beyond it.
static mut INPUT: [u8; (8 << 20) + 256] = [0; (8 << 20) + 256];
static mut STATE: [u32; 8] = [0; 8];

#[unsafe(no_mangle)]
extern "C" fn input() -> *mut u8 {
    &raw mut INPUT as *mut u8
}

#[unsafe(no_mangle)]
extern "C" fn state() -> *mut u32 {
    &raw mut STATE as *mut u32
}

#[unsafe(no_mangle)]
extern "C" fn start() {
    let first = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    unsafe { STATE = first };
}

/// Hashes the first `count` blocks of the input.
#[unsafe(no_mangle)]
extern "C" fn blocks(count: usize) {
    // A worker has one thread, and JavaScript writes the input only between calls.
    let (state, input) = unsafe { (&mut *&raw mut STATE, &*&raw const INPUT) };
    for (group, data) in input.as_chunks().0.iter().take(count.div_ceil(4)).enumerate() {
        let w = schedules(data);
        for lane in 0..4.min(count - group * 4) {
            rounds(state, &w, lane);
        }
    }
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    unreachable()
}
