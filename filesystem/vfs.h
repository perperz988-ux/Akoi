// ZperSwitch - virtual file system primitives.
// Game files arrive from Android's Storage Access Framework as file
// descriptors, so everything is built on random-access File objects.
#pragma once
#include <map>
#include <memory>
#include <string>
#include <vector>

#include "common/types.h"

namespace zp::fs {

class File {
public:
    virtual ~File() = default;
    virtual u64 Size() const = 0;
    // Returns number of bytes read (short read at EOF).
    virtual u64 Read(u64 offset, void* dst, u64 size) const = 0;
    virtual u64 Write(u64, const void*, u64) { return 0; }
    virtual std::string Name() const { return {}; }

    bool ReadExact(u64 offset, void* dst, u64 size) const { return Read(offset, dst, size) == size; }
    template <typename T>
    bool ReadObject(u64 offset, T& obj) const { return ReadExact(offset, &obj, sizeof(T)); }
    std::vector<u8> ReadAll() const;
    std::vector<u8> ReadRange(u64 offset, u64 size) const;
};
using FilePtr = std::shared_ptr<File>;

// File backed by a host descriptor (pread). Takes ownership of fd.
class FdFile final : public File {
public:
    FdFile(int fd, std::string name, bool owns = true);
    ~FdFile() override;
    u64 Size() const override { return size_; }
    u64 Read(u64 offset, void* dst, u64 size) const override;
    u64 Write(u64 offset, const void* src, u64 size) override;
    std::string Name() const override { return name_; }
    int Fd() const { return fd_; }

private:
    int fd_;
    std::string name_;
    bool owns_;
    u64 size_ = 0;
};

FilePtr OpenHostFile(const std::string& path, bool writable = false);

class MemoryFile final : public File {
public:
    explicit MemoryFile(std::vector<u8> data, std::string name = {}) : data_(std::move(data)), name_(std::move(name)) {}
    u64 Size() const override { return data_.size(); }
    u64 Read(u64 offset, void* dst, u64 size) const override;
    u64 Write(u64 offset, const void* src, u64 size) override;
    std::string Name() const override { return name_; }
    const std::vector<u8>& Data() const { return data_; }

private:
    std::vector<u8> data_;
    std::string name_;
};

// Window [offset, offset+size) of a parent file.
class SubFile final : public File {
public:
    SubFile(FilePtr parent, u64 offset, u64 size, std::string name = {})
        : parent_(std::move(parent)), offset_(offset), size_(size), name_(std::move(name)) {}
    u64 Size() const override { return size_; }
    u64 Read(u64 offset, void* dst, u64 size) const override;
    std::string Name() const override { return name_; }

private:
    FilePtr parent_;
    u64 offset_, size_;
    std::string name_;
};

// Flat directory of named files (PFS0/HFS0/ExeFS are flat).
class Directory {
public:
    virtual ~Directory() = default;
    virtual std::vector<std::string> List() const = 0;
    virtual FilePtr Open(const std::string& name) const = 0;
};
using DirectoryPtr = std::shared_ptr<Directory>;

class HostDirectory final : public Directory {
public:
    explicit HostDirectory(std::string path) : path_(std::move(path)) {}
    std::vector<std::string> List() const override;
    FilePtr Open(const std::string& name) const override;
    const std::string& Path() const { return path_; }

private:
    std::string path_;
};

bool EndsWithNoCase(const std::string& s, const std::string& suffix);
bool MakeDirs(const std::string& path);

}  // namespace zp::fs
