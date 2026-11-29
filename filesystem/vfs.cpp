#include "filesystem/vfs.h"

#include <dirent.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <cctype>

namespace zp::fs {

std::vector<u8> File::ReadAll() const { return ReadRange(0, Size()); }

std::vector<u8> File::ReadRange(u64 offset, u64 size) const {
    std::vector<u8> out(size);
    out.resize(Read(offset, out.data(), size));
    return out;
}

FdFile::FdFile(int fd, std::string name, bool owns) : fd_(fd), name_(std::move(name)), owns_(owns) {
    struct stat st{};
    if (fd_ >= 0 && fstat(fd_, &st) == 0) size_ = static_cast<u64>(st.st_size);
}

FdFile::~FdFile() {
    if (owns_ && fd_ >= 0) close(fd_);
}

u64 FdFile::Read(u64 offset, void* dst, u64 size) const {
    if (offset >= size_) return 0;
    size = std::min(size, size_ - offset);
    u64 done = 0;
    while (done < size) {
        const ssize_t r = pread(fd_, static_cast<u8*>(dst) + done, size - done, static_cast<off_t>(offset + done));
        if (r <= 0) break;
        done += static_cast<u64>(r);
    }
    return done;
}

u64 FdFile::Write(u64 offset, const void* src, u64 size) {
    u64 done = 0;
    while (done < size) {
        const ssize_t r = pwrite(fd_, static_cast<const u8*>(src) + done, size - done, static_cast<off_t>(offset + done));
        if (r <= 0) break;
        done += static_cast<u64>(r);
    }
    size_ = std::max(size_, offset + done);
    return done;
}

FilePtr OpenHostFile(const std::string& path, bool writable) {
    const int fd = open(path.c_str(), writable ? (O_RDWR | O_CREAT) : O_RDONLY, 0644);
    if (fd < 0) return nullptr;
    const auto slash = path.find_last_of('/');
    return std::make_shared<FdFile>(fd, slash == std::string::npos ? path : path.substr(slash + 1));
}

u64 MemoryFile::Read(u64 offset, void* dst, u64 size) const {
    if (offset >= data_.size()) return 0;
    size = std::min<u64>(size, data_.size() - offset);
    std::memcpy(dst, data_.data() + offset, size);
    return size;
}

u64 MemoryFile::Write(u64 offset, const void* src, u64 size) {
    if (offset + size > data_.size()) data_.resize(offset + size);
    std::memcpy(data_.data() + offset, src, size);
    return size;
}

u64 SubFile::Read(u64 offset, void* dst, u64 size) const {
    if (offset >= size_) return 0;
    size = std::min(size, size_ - offset);
    return parent_->Read(offset_ + offset, dst, size);
}

std::vector<std::string> HostDirectory::List() const {
    std::vector<std::string> out;
    if (DIR* d = opendir(path_.c_str())) {
        while (dirent* e = readdir(d)) {
            std::string n = e->d_name;
            if (n != "." && n != "..") out.push_back(n);
        }
        closedir(d);
    }
    std::sort(out.begin(), out.end());
    return out;
}

FilePtr HostDirectory::Open(const std::string& name) const { return OpenHostFile(path_ + "/" + name); }

bool EndsWithNoCase(const std::string& s, const std::string& suffix) {
    if (suffix.size() > s.size()) return false;
    for (size_t i = 0; i < suffix.size(); ++i)
        if (std::tolower(static_cast<unsigned char>(s[s.size() - suffix.size() + i])) !=
            std::tolower(static_cast<unsigned char>(suffix[i])))
            return false;
    return true;
}

bool MakeDirs(const std::string& path) {
    std::string cur;
    for (size_t i = 0; i < path.size(); ++i) {
        cur.push_back(path[i]);
        if (path[i] == '/' || i + 1 == path.size()) {
            if (cur.size() > 1) mkdir(cur.c_str(), 0755);
        }
    }
    struct stat st{};
    return stat(path.c_str(), &st) == 0 && S_ISDIR(st.st_mode);
}

}  // namespace zp::fs
